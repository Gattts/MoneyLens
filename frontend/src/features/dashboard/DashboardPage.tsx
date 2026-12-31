import { useMutation } from '@tanstack/react-query'
import { AlertTriangleIcon, CheckIcon, PlusIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Amount, MaskedText, ProgressBar } from '@/components/money-display'
import { Chip, ChipsSkeleton, PageHeader, SectionCard, SentenceSkeleton } from '@/components/page'
import { LoadingBlock, QueryError } from '@/components/query-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { invoiceStatusText, invoiceTotalText } from '@/features/cards/invoice-status'
import { availableText } from '@/features/cards/limit-text'
import { ruleText } from '@/features/cards/rule-text'
import { ForecastCard } from '@/features/forecast/ForecastCard'
import { AlertBanner } from '@/features/limits/AlertBanner'
import { LimitsCard } from '@/features/limits/LimitsCard'
import { MonthCalendar } from '@/features/month-calendar/MonthCalendar'
import { OutstandingSection } from '@/features/pending/OutstandingSection'
import { ConfirmFixa } from '@/features/recurring/ConfirmFixa'
import { useConfirmFixa } from '@/features/recurring/useConfirmFixa'
import { TransactionDialog } from '@/features/transactions/TransactionDialog'
import { useMonthParam } from '@/hooks/usePeriodParams'
import { api, ApiError } from '@/lib/api'
import {
  currentMonth,
  formatDate,
  formatDayMonth,
  formatMonthLabel,
  formatMonthShort,
  monthOf,
  todayIso,
} from '@/lib/dates'
import { BUCKET_LABELS, DATE_SOURCE_LABELS, THERMOMETER_LABELS } from '@/lib/labels'
import { directionOf, entryTone } from '@/lib/money'
import { useCards, useInvoice, useInvoiceImports, useLeftover, useMonthSummary, useRefreshData } from '@/lib/queries'
import type { Card, DateSource, InvoiceSummary, MonthSummary, PendingOccurrence, Thermometer } from '@/lib/types'
import { cn } from '@/lib/utils'

import { InvoiceDatesForm } from './InvoiceDatesForm'
import { LeftoverCard } from './LeftoverCard'
import { type LeftoverStat, leftoverStat } from './leftover-labels'

// O contraste destes selos é conferido em palette-contrast.test.ts: no claro, a cor a 10% por cima do card; no
// escuro, um selo opaco com 15% da cor no fundo da página (a cor clara por cima do card escuro apagava o texto).
const THERMOMETER_STYLES: Record<Thermometer['status'], string> = {
  no_data: 'bg-muted text-muted-foreground',
  controlled: 'bg-income/10 text-income dark:bg-[color-mix(in_srgb,var(--income)_15%,var(--background))]',
  warning: 'bg-warning-fill/10 text-warning dark:bg-[color-mix(in_srgb,var(--warning-fill)_15%,var(--background))]',
  negative: 'bg-expense/10 text-expense dark:bg-[color-mix(in_srgb,var(--expense)_15%,var(--background))]',
}

function thermometerText({ status, spending_pct, limit_pct }: Thermometer): string {
  if (status === 'no_data') return 'Lance receitas e gastos para ver como o mês está.'
  if (spending_pct === null) return 'Há gastos, mas nenhuma receita prevista neste mês.'
  const pct = spending_pct.toLocaleString('pt-BR')
  return `Necessidades e desejos somam ${pct}% da renda prevista. Seu plano é gastar até ${limit_pct}%.`
}

/**
 * ", dos quais R$ 300,00 previstos", quando parte do valor do chip ainda é prevista. O "dos quais" diz que é uma parte
 * do valor: com o "·" de antes, o chip era lido como uma soma. Vai no mesmo `<span>` do valor: o `Chip` é flex com vão
 * entre os itens, e solto ele descolaria a vírgula do valor e se partiria em colunas no celular.
 */
function ForecastSuffix({ cents }: { cents: number }) {
  if (cents <= 0) return null
  return (
    <>
      , dos quais <Amount cents={cents} /> previstos
    </>
  )
}

/**
 * Os chips do alto do Resumo: o mês em números e, no 4º, o rodapé do "Vai sobrar" (ou o Resultado do mês). Entram
 * juntos, com a frase; até lá, o `ChipsSkeleton` guarda o lugar deles, para a fileira não empurrar a página.
 */
function SummaryChips({ summary, stat }: { summary: MonthSummary; stat: LeftoverStat }) {
  const spending = summary.needs.total_cents + summary.wants.total_cents
  const spendingPending = summary.needs.pending_cents + summary.wants.pending_cents
  return (
    <>
      <Chip>
        Receitas{' '}
        <span>
          <Amount
            cents={summary.income.total_cents}
            tone={summary.income.total_cents > 0 ? 'income' : undefined}
            spoken={false}
          />
          <ForecastSuffix cents={summary.income.pending_cents} />
        </span>
      </Chip>
      <Chip>
        Gastos{' '}
        <span>
          <Amount cents={spending} tone={spending > 0 ? 'expense' : undefined} spoken={false} />
          <ForecastSuffix cents={spendingPending} />
        </span>
      </Chip>
      <Chip>
        Poupança{' '}
        <span>
          <Amount cents={summary.savings.total_cents} tone="savings" spoken={false} />
          <ForecastSuffix cents={summary.savings.pending_cents} />
        </span>
      </Chip>
      <Chip tone={stat.hintDanger ? 'expense' : undefined}>
        {stat.hint}
        {stat.hintCents !== null && (
          <>
            : <Amount cents={stat.hintCents} tone={directionOf(stat.hintCents)} />
          </>
        )}
      </Chip>
    </>
  )
}

function BudgetSection({ summary }: { summary: MonthSummary }) {
  const thermometer = summary.thermometer
  return (
    <SectionCard
      title="Orçamento do mês"
      description="Quanto de cada grupo já foi usado, considerando as fixas previstas."
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
          <span className={cn('rounded-md px-2.5 py-1 text-sm font-semibold', THERMOMETER_STYLES[thermometer.status])}>
            {THERMOMETER_LABELS[thermometer.status]}
          </span>
          <p className="text-sm text-muted-foreground">{thermometerText(thermometer)}</p>
        </div>
        {summary.income.total_cents === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sem receita prevista neste mês, não há como dividir o orçamento.{' '}
            <Link to="/fixas" className="font-medium text-foreground underline underline-offset-4">
              Cadastre seu salário como fixa
            </Link>{' '}
            ou lance uma receita.
          </p>
        ) : (
          summary.budget.map((line) => (
            <ProgressBar
              key={line.bucket}
              label={`${BUCKET_LABELS[line.bucket]} (${line.percent}% da renda)`}
              value={line.used_cents}
              max={line.planned_cents}
              tone={line.bucket}
              overflowIsBad={line.bucket !== 'savings'}
              detail={
                <>
                  <Amount cents={line.used_cents} /> de <Amount cents={line.planned_cents} /> ·{' '}
                  {line.remaining_cents >= 0
                    ? line.bucket === 'savings'
                      ? 'faltam'
                      : 'sobram'
                    : line.bucket === 'savings'
                      ? 'passou da meta em'
                      : 'estourou em'}{' '}
                  <Amount cents={Math.abs(line.remaining_cents)} />
                </>
              }
            />
          ))
        )}
      </div>
    </SectionCard>
  )
}

/** Uma ocorrência é a fixa num mês. */
const occurrenceKey = (occurrence: PendingOccurrence) => `${occurrence.rule_id}-${occurrence.date}`

/** As fixas a confirmar de um mês que não é o atual (no mês atual, elas ficam nas Pendências e no calendário). */
function FixasToConfirmSection({ pending }: { pending: PendingOccurrence[] }) {
  const refresh = useRefreshData()
  const confirm = useMutation({
    mutationFn: ({ occurrence, date }: { occurrence: PendingOccurrence; date?: string }) => {
      const month = monthOf(occurrence.date)
      return api.recurring.confirm(occurrence.rule_id, date ? { month, date } : { month })
    },
    onSuccess: (_transaction, { occurrence }) => {
      toast.success(`“${occurrence.description}” confirmada.`)
      void refresh()
    },
    onError: (error) => toast.error(error.message),
    onSettled: (_result, _error, { occurrence }) => inFlight.current.delete(occurrenceKey(occurrence)),
  })
  // O `disabled` só chega na próxima renderização; num clique duplo, o 2º clique viria antes dele.
  const inFlight = useRef(new Set<string>())

  function confirmOnce(occurrence: PendingOccurrence, date?: string) {
    if (inFlight.current.has(occurrenceKey(occurrence))) return
    inFlight.current.add(occurrenceKey(occurrence))
    confirm.mutate({ occurrence, date })
  }

  return (
    <SectionCard title="Fixas a confirmar" description="Entram como previstas; confirme quando pagar ou receber.">
      {pending.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma fixa pendente neste mês.</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {pending.map((occurrence) => (
            <li key={occurrenceKey(occurrence)} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{occurrence.description}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(occurrence.date)} ·{' '}
                  <Amount cents={occurrence.amount_cents} tone={entryTone(occurrence)} />
                  {occurrence.payment_month !== monthOf(occurrence.date) &&
                    ` · entra em ${formatMonthShort(occurrence.payment_month)}`}
                </p>
              </div>
              <ConfirmFixa
                name={occurrence.description}
                scheduled={occurrence.date}
                kind={occurrence.kind}
                askDate={occurrence.payment_method !== 'credit_card'}
                icon={<CheckIcon />}
                disabled={confirm.isPending}
                onConfirm={(date) => confirmOnce(occurrence, date)}
              />
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function CategoriesSection({ summary }: { summary: MonthSummary }) {
  const categories = summary.by_category
  const largest = categories[0]?.total_cents ?? 0
  return (
    <SectionCard
      title="Para onde foi o dinheiro"
      description="Despesas pagas no mês por categoria, incluindo fixas previstas; compras no cartão entram no mês em que a fatura vence."
    >
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma despesa neste mês.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {categories.map((category) => (
            <ProgressBar
              key={category.category_id}
              label={`${category.icon} ${category.name}`.trim()}
              value={category.total_cents}
              max={largest}
              tone="neutral"
              overflowIsBad={false}
              detail={<Amount cents={category.total_cents} />}
            />
          ))}
        </div>
      )}
    </SectionCard>
  )
}

function CardsSection({ month }: { month: string }) {
  const cards = useCards()
  const active = cards.data?.filter((card) => !card.archived) ?? []
  return (
    <SectionCard
      title="Cartões"
      description="Fatura que vence no mês e limite usado hoje (inclui parcelas futuras)."
      action={
        <Button asChild variant="ghost" size="sm">
          <Link to="/cartoes">Ver cartões</Link>
        </Button>
      }
    >
      {cards.isError ? (
        <QueryError error={cards.error} onRetry={() => void cards.refetch()} />
      ) : cards.isPending ? (
        <LoadingBlock rows={2} />
      ) : active.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum cartão cadastrado.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {active.map((card) => (
            <CardInvoiceRow key={card.id} card={card} month={month} />
          ))}
        </div>
      )}
    </SectionCard>
  )
}

const NO_INVOICE_DUE = 'Nenhuma fatura deste cartão vence neste mês.'

/** A data com a origem ao lado: "05/01/2027 (previsto)". */
function sourced(text: string, source: DateSource): string {
  return `${text} (${DATE_SOURCE_LABELS[source]})`
}

type InvoiceDates = Pick<InvoiceSummary, 'status' | 'closing_date' | 'closing_source' | 'due_date' | 'due_source'>

/** Fatura aberta ainda pode receber compras: mostra quando fecha, além de quando vence. */
function invoiceDates(invoice: InvoiceDates): string {
  const due = sourced(formatDate(invoice.due_date), invoice.due_source)
  return invoice.status === 'open'
    ? `Fecha em ${sourced(formatDate(invoice.closing_date), invoice.closing_source)} · vence em ${due}`
    : `Vence em ${due}`
}

type Checkable = Pick<InvoiceSummary, 'month' | 'can_edit_closing' | 'can_edit_due'>

/** Só a fatura aberta e a fechada que ainda vai vencer têm datas para conferir (e não as da fatura importada). */
const canCheck = (invoice: Checkable) => invoice.can_edit_closing || invoice.can_edit_due

function CheckDatesButton({ invoice, onClick }: { invoice: Checkable; onClick: () => void }) {
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto self-start p-0 text-xs"
      aria-label={`Conferir datas da fatura de ${formatMonthLabel(invoice.month)}`}
      onClick={onClick}
    >
      Conferir datas
    </Button>
  )
}

/** "Acertou a última fatura" ou "Acertou as 3 últimas faturas". */
function hitsText(hits: number): string {
  return hits === 1 ? 'a última fatura' : `as ${hits} últimas faturas`
}

function CardInvoiceRow({ card, month }: { card: Card; month: string }) {
  // O backend sabe qual fatura vence no mês: a regra do cartão pode ter mudado no caminho.
  const invoice = useInvoice(card.id, { paidIn: month })
  const available = availableText(card)
  const noneDue = invoice.error instanceof ApiError && invoice.error.status === 404
  // No mês atual, a fatura aberta agora (a da tela Cartões) aparece embaixo quando não é a que vence no mês.
  const isCurrent = month === currentMonth()
  const open = card.current_invoice
  const showOpen = isCurrent && invoice.data?.month !== open.month
  const due = invoice.data && !invoice.isPlaceholderData ? invoice.data : undefined
  const [checking, setChecking] = useState<InvoiceSummary | null>(null)
  return (
    <div role="group" aria-label={card.name} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">{card.name}</span>
        {noneDue ? (
          <span className="text-muted-foreground">{NO_INVOICE_DUE}</span>
        ) : invoice.isError ? (
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => void invoice.refetch()}>
            Fatura indisponível. Tentar de novo
          </Button>
        ) : invoice.data ? (
          <span className="flex items-center gap-2">
            <span className="tabular-nums">
              <MaskedText text={invoiceTotalText(invoice.data.total_cents)} />
            </span>
            <Badge variant="outline">
              <MaskedText text={invoiceStatusText(invoice.data)} />
            </Badge>
          </span>
        ) : (
          <span className="text-muted-foreground">Carregando…</span>
        )}
      </div>
      <ProgressBar
        label="Limite usado"
        value={Math.max(card.used_cents, 0)} // com crédito sobrando, nada do limite está usado
        max={card.limit_cents}
        tone="neutral"
        detail={invoice.data ? `${invoiceDates(invoice.data)} · ${available}` : available}
      />
      {due && canCheck(due) && <CheckDatesButton invoice={due} onClick={() => setChecking(due)} />}
      {due?.also_due.map((other) => (
        <p key={other} className="text-xs text-muted-foreground">
          Também vence neste mês a fatura de {formatMonthLabel(other)}.
        </p>
      ))}
      {showOpen && (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <p className="text-xs text-muted-foreground">
            Aberta agora: <MaskedText text={invoiceTotalText(open.total_cents)} />
            {open.paid_cents > 0 && (
              <>
                {' '}
                · antecipado <Amount cents={open.paid_cents} />
              </>
            )}{' '}
            · fecha {sourced(formatDayMonth(open.closing_date), open.closing_source)} · vence{' '}
            {sourced(formatDayMonth(open.due_date), open.due_source)}
          </p>
          {canCheck(open) && <CheckDatesButton invoice={open} onClick={() => setChecking(open)} />}
        </div>
      )}
      {isCurrent && card.check_dates && (
        <p className="flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangleIcon className="size-3.5" aria-hidden />
          Confira as datas no app do banco
        </p>
      )}
      {isCurrent && card.new_rule_hits !== null && (
        <p className="text-xs text-muted-foreground">
          O {card.name} agora {ruleText(card.rule)}. Acertou {hitsText(card.new_rule_hits)}.
        </p>
      )}
      {checking && <InvoiceDatesForm card={card} invoice={checking} onDone={() => setChecking(null)} />}
    </div>
  )
}

/** Compras do mês no cartão que entram em faturas dos meses seguintes (some quando não há nenhuma). */
function DeferredSection({ deferred }: { deferred: MonthSummary['deferred'] }) {
  if (deferred.length === 0) return null
  return (
    <SectionCard
      title="Para pagar depois"
      description="Compras deste mês no cartão que entram em faturas dos próximos meses."
    >
      <ul className="flex flex-col divide-y">
        {deferred.map((item) => (
          <li
            key={`${item.card_id}-${item.payment_month}`}
            className="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <span className="font-medium">{item.card_name}</span>
            <span className="tabular-nums">
              <Amount cents={item.total_cents} /> · entra em {formatMonthShort(item.payment_month)}
            </span>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}

/** Aviso das linhas de faturas e extratos que ainda esperam categoria (some quando não há nenhuma). */
function StandbyNotice() {
  const imports = useInvoiceImports()
  if (!imports.data || imports.data.standby_count === 0) return null
  const { standby_count: count, standby_cents: cents } = imports.data
  return (
    <SectionCard title="Importações com itens em standby">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          {count} item(ns) em standby (<Amount cents={cents} />)
        </span>
        <Button asChild size="sm" variant="outline">
          <Link to="/faturas">Resolver</Link>
        </Button>
      </div>
    </SectionCard>
  )
}

export function DashboardPage() {
  const [month] = useMonthParam()
  const summary = useMonthSummary(month)
  const isCurrent = month === currentMonth()
  const today = todayIso()
  const [creating, setCreating] = useState(false)
  // Um só "Confirmar" para a página: a fixa de hoje aparece nas Pendências e no painel do dia, e os dois botões
  // ficam desligados juntos enquanto ela confirma.
  const confirming = useConfirmFixa()
  // Quando o "Confirmar" tira a última pendência, o foco vai para o dia do calendário que recebe o Tab.
  const calendarFocus = useRef<HTMLButtonElement>(null)
  // No mês atual, com saldo informado, a frase diz quanto vai sobrar até a véspera do salário, e o 4º chip traz o
  // Resultado do mês. Enquanto o resumo do mês novo não chega (o da tela ainda é o do mês anterior), fica o esqueleto
  // da frase e os chips somem; se ele falha, o título fica simples. No mês atual, a frase e o 4º chip esperam também o
  // "Vai sobrar", para não mostrar o "Resultado do mês" e trocar logo depois; se ele falha, fica o "Resultado do mês".
  const leftover = useLeftover(isCurrent)
  const waiting = isCurrent && leftover.isPending
  const current = summary.data && !summary.isPlaceholderData ? summary.data : undefined
  const stat =
    current && !waiting
      ? leftoverStat(
          isCurrent ? leftover.data : undefined,
          current.balance_cents,
          current.realized_balance_cents,
          month,
        )
      : null

  return (
    <>
      <PageHeader
        title="Resumo"
        month={month}
        sentence={
          summary.isError ? undefined : stat ? (
            <>
              {stat.sentence.before}
              <Amount
                cents={stat.cents}
                tone={stat.tone === 'danger' ? 'expense' : directionOf(stat.cents)}
                spoken={!stat.sentence.saysDirection}
              />
              {stat.sentence.after}
            </>
          ) : (
            <SentenceSkeleton />
          )
        }
        chips={current && (stat ? <SummaryChips summary={current} stat={stat} /> : <ChipsSkeleton count={4} />)}
        actions={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon /> Novo lançamento
          </Button>
        }
      />
      {/* As Pendências não dependem do resumo do mês: com ele em erro, a lista que a Hoje anuncia continua aqui. */}
      {isCurrent && <OutstandingSection today={today} confirming={confirming} afterEmpty={calendarFocus} />}
      {/* A caixa rosa dos avisos vem depois: ela repete contas das Pendências, sem o Confirmar, e no alto era lida como
          a lista de pendências. */}
      {isCurrent && <AlertBanner />}
      {summary.isError ? (
        <QueryError error={summary.error} onRetry={() => void summary.refetch()} />
      ) : summary.isPending ? (
        <LoadingBlock rows={6} />
      ) : (
        <>
          <StandbyNotice />
          <MonthCalendar
            key={month}
            month={month}
            today={today}
            pending={summary.data.pending}
            confirming={confirming}
            focusRef={calendarFocus}
          />
          {/* Duas colunas independentes: cada card cola no de cima, sem buraco quando as alturas diferem. */}
          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <div className="flex flex-col gap-4">
              <BudgetSection summary={summary.data} />
              <CategoriesSection summary={summary.data} />
            </div>
            <div data-dashboard-column className="flex flex-col gap-4">
              {isCurrent ? <LeftoverCard /> : <FixasToConfirmSection pending={summary.data.pending} />}
              {isCurrent && <ForecastCard />}
              <CardsSection month={month} />
              <DeferredSection deferred={summary.data.deferred} />
            </div>
          </div>
          {isCurrent && <LimitsCard />}
        </>
      )}
      <TransactionDialog open={creating} onOpenChange={setCreating} month={month} />
    </>
  )
}
