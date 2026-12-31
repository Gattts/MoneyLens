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
    <li className="flex flex-col gap-2 py-2.5">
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
    <li className="flex flex-col gap-2 py-2.5">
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
 * linha é um esqueleto, para o texto não trocar na frente da pessoa. A vencida tem "Marcar como paga"; a próxima
 * leva para Cartões.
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
      <li className="py-2.5">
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
  if (kind === 'upcoming') {
    // A que vence nos próximos dias quase sempre já fechou, e Cartões só mostra a fatura aberta: o toque abre a janela
    // desta fatura, como o "Marcar como paga". Sem o cartão carregado, fica o caminho para Cartões.
    const row =
      '-mx-2 block rounded-lg px-2 py-2.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50'
    return (
      <li>
        {card && month ? (
          <button
            type="button"
            className={`${row} w-[calc(100%+1rem)] text-left`}
            onClick={(event) => onPay(card, month, event.currentTarget)}
          >
            {text}
          </button>
        ) : (
          <Link to="/cartoes" className={row}>
            {text}
          </Link>
        )}
      </li>
    )
  }
  return (
    <li className="flex flex-col gap-2 py-2.5">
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
