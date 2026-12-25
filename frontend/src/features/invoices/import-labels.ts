import { invoiceTotalText } from '@/features/cards/invoice-status'
import { formatDate } from '@/lib/dates'
import { bankName } from '@/lib/labels'
import { formatCents } from '@/lib/money'
import type { InvoiceImport, InvoiceImportDetail } from '@/lib/types'

export const isStatement = (item: InvoiceImport) => item.source === 'account_statement'

/** "Extrato Nubank" ou "Fatura <cartão>". */
export function importName(item: InvoiceImport, cardName?: string): string {
  return isStatement(item) ? `Extrato ${bankName(item.bank)}` : `Fatura ${cardName ?? 'Cartão'}`
}

/** O período do extrato ou o vencimento da fatura. */
export function importHeading(item: InvoiceImport): string {
  if (isStatement(item) && item.period_start && item.period_end) {
    return `${formatDate(item.period_start)} a ${formatDate(item.period_end)}`
  }
  return item.due_date ? `Vence ${formatDate(item.due_date)}` : ''
}

export function importDescription(detail: InvoiceImportDetail): string {
  if (!isStatement(detail)) {
    // A fatura do Nubank com mais crédito que compras imprime um total negativo: vira "crédito de R$ X".
    const total =
      detail.total_cents < 0 ? invoiceTotalText(detail.total_cents) : `total ${formatCents(detail.total_cents)}`
    return `${importHeading(detail)} · ${total}`
  }
  const income = detail.lines.filter((line) => line.is_credit).reduce((sum, line) => sum + line.amount_cents, 0)
  return `${importHeading(detail)} · entradas ${formatCents(income)} · saídas ${formatCents(detail.total_cents)}`
}
