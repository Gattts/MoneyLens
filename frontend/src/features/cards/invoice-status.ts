import { formatDayMonth } from '@/lib/dates'
import { INVOICE_STATUS_LABELS } from '@/lib/labels'
import { formatCents } from '@/lib/money'
import type { InvoiceSummary } from '@/lib/types'

type StatusFields = Pick<InvoiceSummary, 'status' | 'paid_on' | 'remaining_cents'> &
  Partial<Pick<InvoiceSummary, 'paid_cents'>>

/** "Paga em 05/11", "Paga em parte (faltam R$ 40,00)", "Aberta · antecipado R$ 400,00", "Vencida, sem pagamento"… */
export function invoiceStatusText(invoice: StatusFields): string {
  const paid = invoice.paid_cents ?? 0
  if (invoice.status === 'open' && paid > 0) return `Aberta · antecipado ${formatCents(paid)}`
  if (invoice.status === 'paid' && invoice.paid_on) return `Paga em ${formatDayMonth(invoice.paid_on)}`
  if (invoice.status === 'partially_paid') return `Paga em parte (faltam ${formatCents(invoice.remaining_cents)})`
  return INVOICE_STATUS_LABELS[invoice.status]
}

/**
 * O total da fatura sem "-R$": quando os créditos passam das compras, "crédito de R$ 50,00". Hoje só o total impresso
 * de uma importação (a fatura do Nubank com mais crédito que compras) chega negativo. As faturas do app somam valores
 * positivos, e esse ramo fica nelas como defesa.
 */
export function invoiceTotalText(cents: number): string {
  return cents < 0 ? `crédito de ${formatCents(-cents)}` : formatCents(cents)
}
