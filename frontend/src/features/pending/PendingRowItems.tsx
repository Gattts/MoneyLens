import { Link } from 'react-router'

import { Amount, type MoneyTone } from '@/components/money-display'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { itemName, payInvoiceLabel } from '@/features/dashboard/leftover-labels'
import { ConfirmFixa } from '@/features/recurring/ConfirmFixa'
import { directionOf, entryTone } from '@/lib/money'
import { useInvoice } from '@/lib/queries'
import type { Bucket, Card, LeftoverItem, PendingFixa, PendingOccurrence } from '@/lib/types'

import { fixaDetail, invoiceDetail, signedCents } from './pending-rows'

/**
 * Cada linha pode receber o foco (fora da ordem do Tab): depois do "Ver mais", o foco vai para a 1ª linha nova, e o
 * leitor de tela lê a linha inteira antes dos botões dela.
 */
const ROW =
  'relative outline-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-y-0 focus-visible:after:-inset-x-2 focus-visible:after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/50'

// No celular, alvo de toque de pelo menos 44px (spec 8.11): os botões crescem até 44px de altura.
const TOUCH = 'max-md:min-h-11'

/**
 * Nome, detalhe e valor de uma linha das Pendências (e da lista do "Pagar fatura"). O tom segue a direção do valor; a
 * fixa passa o dela (`entryTone`), para o aporte na Poupança sair na cor do grupo, sem seta.
 */
export function RowText({
  name,
  detail,
  cents,
  tone = directionOf(cents),
}: {
  name: string
  detail: string
  cents: number
  tone?: MoneyTone
}) {
  return (
    <span className="flex items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium [overflow-wrap:anywhere]">{name}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      {/* A Poupança não tem seta: o valor sai sem o sinal, como no "Fixas a confirmar". */}
      <Amount cents={tone === 'savings' ? Math.abs(cents) : cents} tone={tone} className="text-sm" />
    </span>
  )
}

export function FixaRow({
  fixa,
  bucket,
  today,
  disabled,
  onConfirm,
}: {
  fixa: PendingFixa
  /** O grupo da fixa, que o `pending_until_today` não traz (vem dos resumos). */
  bucket: Bucket | null
  today: string
  disabled: boolean
  onConfirm: (date?: string) => void
}) {
  const kind = fixa.amount_cents > 0 ? 'income' : 'expense'
  return (
    <li tabIndex={-1} className={`flex flex-col gap-2 py-2.5 ${ROW}`}>
      <RowText
        name={fixa.description}
        detail={fixaDetail(fixa, today)}
        cents={fixa.amount_cents}
        tone={entryTone({ kind, bucket })}
      />
      <span className="self-start">
        <ConfirmFixa
          name={fixa.description}
          scheduled={fixa.date}
          kind={kind}
          disabled={disabled}
          controlClassName={TOUCH}
          onConfirm={onConfirm}
        />
      </span>
    </li>
  )
}

/** Uma fixa no cartão das Pendências: confirma num clique, sem perguntar o dia, porque o dia é o da compra. */
export function CardFixaRow({
  occurrence,
  today,
  disabled,
  onConfirm,
}: {
  occurrence: PendingOccurrence
  today: string
  disabled: boolean
  onConfirm: (date?: string) => void
}) {
  return (
    <li tabIndex={-1} className={`flex flex-col gap-2 py-2.5 ${ROW}`}>
      <RowText
        name={occurrence.description}
        detail={fixaDetail(occurrence, today)}
        cents={signedCents(occurrence)}
        tone={entryTone(occurrence)}
      />
      <span className="self-start">
        <ConfirmFixa
          name={occurrence.description}
          scheduled={occurrence.date}
          kind={occurrence.kind}
          askDate={false}
          disabled={disabled}
          controlClassName={TOUCH}
          onConfirm={onConfirm}
        />
      </span>
    </li>
  )
}

/**
 * Uma fatura das Pendências. A data impressa vem da própria fatura, uma chamada por linha; até ela chegar, a
 * linha é um esqueleto, para o texto não trocar na frente da pessoa. A vencida e a dos próximos dias têm o mesmo
 * "Marcar como paga" do painel do dia: a próxima quase sempre já fechou, e Cartões só mostra a fatura aberta. Sem o
 * cartão carregado, a vencida fica sem o botão e a próxima leva para Cartões.
 */
export function InvoiceRow({
  kind,
  item,
  card,
  onPay,
}: {
  kind: 'overdue' | 'upcoming'
  item: LeftoverItem
  card: Card | undefined
  /** `opener` é o botão tocado: o foco volta a ele quando a janela fecha, mesmo no Safari, onde o toque não o foca. */
  onPay: (card: Card, month: string, opener: HTMLElement) => void
}) {
  const invoice = useInvoice(item.card_id ?? 0, { month: item.invoice_month ?? undefined })
  if (invoice.isPending) {
    return (
      <li tabIndex={-1} className={`py-2.5 ${ROW}`}>
        <span className="sr-only">Carregando a fatura</span>
        <Skeleton className="h-9 w-full" />
      </li>
    )
  }
  const text = (
    <RowText
      name={itemName(item)}
      detail={invoiceDetail({ kind, item }, invoice.data?.shown_due_date ?? null)}
      cents={item.amount_cents}
    />
  )
  const month = item.invoice_month
  if (kind === 'upcoming' && !(card && month)) {
    // Sem o cartão carregado, a próxima fatura fica com o caminho para Cartões.
    return (
      <li tabIndex={-1} className={ROW}>
        <Link
          to="/cartoes"
          className="-mx-2 block rounded-lg px-2 py-2.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {text}
        </Link>
      </li>
    )
  }
  return (
    <li tabIndex={-1} className={`flex flex-col gap-2 py-2.5 ${ROW}`}>
      {text}
      {card && month && (
        <Button
          size="sm"
          variant="outline"
          className={`self-start ${TOUCH}`}
          aria-label={payInvoiceLabel(item.name, item.paid_by_other)}
          onClick={(event) => onPay(card, month, event.currentTarget)}
        >
          Marcar como paga
        </Button>
      )}
    </li>
  )
}
