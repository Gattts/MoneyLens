import { toast } from 'sonner'

import { Amount } from '@/components/money-display'
import { Button } from '@/components/ui/button'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { formatDate, formatDayMonth } from '@/lib/dates'
import { SKIP_REASON_LABELS } from '@/lib/labels'
import type { Card, InvoiceImportDetail, InvoiceLine } from '@/lib/types'

import { CardPaymentActions } from './CardPaymentActions'
import { skippedLines } from './invoice-groups'

const INCLUDE_LABELS: Partial<Record<NonNullable<InvoiceLine['skip_reason']>, string>> = {
  duplicate: 'Importar mesmo assim',
  already_imported: 'Importar mesmo assim',
  ignored: 'Voltar para o standby',
}

function reasonText(line: InvoiceLine): string | null {
  if (line.payment_id !== null) {
    return line.skip_reason === 'payment'
      ? 'Pagamento da fatura anterior (registrado)'
      : 'Pagamento de fatura (registrado)'
  }
  // O valor bate com um pagamento de fatura feito à mão (a parte mandada à dona do cartão, por exemplo).
  if (line.manual_payment) return 'Já registrado à mão'
  // O pagamento lido na fatura do cartão (Inter ou Nubank) já registrou este pagamento.
  if (line.invoice_payment) return 'Já registrado pela fatura do cartão'
  if (line.skip_reason === 'card_payment') {
    const suggestion = line.payment_suggestion
    return suggestion
      ? `Parece o pagamento da fatura ${suggestion.card_name} (venc. ${formatDayMonth(suggestion.due_date)})`
      : 'Pagamento de fatura: escolha o cartão e a fatura'
  }
  // A trava de distância deixou onde está a parcela parecida de outra compra: nada foi ligado a esta linha.
  if (line.skip_reason === 'existing_installment' && line.transaction_id === null) {
    const { installment_number: number, installment_total: total } = line
    const parcel = number && total ? `a parcela ${number}/${total}` : 'uma parcela'
    return `Parece ${parcel} de uma compra já lançada, mas ela está longe desta fatura e ficou onde está. Se for uma compra nova, lance à mão.`
  }
  if (line.duplicate_of) return `Parece a fixa ${line.duplicate_of}: confirme a fixa no Início.`
  return line.skip_reason && SKIP_REASON_LABELS[line.skip_reason]
}

export function SkippedSection({
  lines,
  cards = [],
  investment = null,
  onChanged,
}: {
  lines: InvoiceLine[]
  cards?: Card[]
  investment?: InvoiceImportDetail['investment']
  onChanged: () => void
}) {
  const including = useSingleFlight()
  const skipped = skippedLines(lines)
  if (skipped.length === 0) return null

  function include(line: InvoiceLine) {
    void including.run(async () => {
      try {
        await api.invoiceLines.include(line.id)
        onChanged()
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : 'Não foi possível incluir.')
      }
    })
  }

  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Fora da importação ({skipped.length})</summary>
      {investment && (investment.applied_cents > 0 || investment.redeemed_cents > 0) && (
        <p className="mt-3 text-sm">
          Aplicou <Amount cents={investment.applied_cents} />, resgatou <Amount cents={investment.redeemed_cents} />.
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-2">
        {skipped.map((line) => {
          const includeLabel = line.skip_reason ? INCLUDE_LABELS[line.skip_reason] : undefined
          return (
            <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate">
                  {formatDate(line.date)} · {line.description} ·{' '}
                  <Amount cents={line.amount_cents} tone={line.is_credit ? 'income' : 'expense'} />
                </span>
                <span className="text-muted-foreground">{reasonText(line)}</span>
              </span>
              {line.skip_reason === 'card_payment' && line.payment_id === null && (
                <CardPaymentActions line={line} cards={cards} onChanged={onChanged} />
              )}
              {includeLabel && (
                <Button size="sm" variant="outline" disabled={including.pending} onClick={() => include(line)}>
                  {includeLabel}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </details>
  )
}
