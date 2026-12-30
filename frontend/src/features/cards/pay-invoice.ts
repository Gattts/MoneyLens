import { isOverdueInvoice } from '@/features/dashboard/leftover-labels'
import type { Card, Leftover, LeftoverItem } from '@/lib/types'

/**
 * As faturas do "Pagar fatura": as que o card Dinheiro trata como "a pagar", mas sem o limite de 7 dias. São as
 * vencidas sem pagamento completo e as que o banco cobra a partir de hoje (a lista da sobra vai até o horizonte),
 * com algum valor a pagar. Primeiro as vencidas; depois, pelo dia em que o banco cobra.
 */
export function payableInvoices(leftover: Leftover, today: string): LeftoverItem[] {
  const late: LeftoverItem[] = []
  const next: LeftoverItem[] = []
  for (const item of leftover.items) {
    if (item.kind !== 'invoice' || !item.due_date) continue
    if (isOverdueInvoice(item)) late.push(item)
    else if (item.due_date >= today && item.amount_cents !== 0) next.push(item)
  }
  const byDue = (a: LeftoverItem, b: LeftoverItem) => (a.due_date ?? '').localeCompare(b.due_date ?? '')
  return [...late.sort(byDue), ...next.sort(byDue)]
}

/** O "Pagar fatura" só aparece para quem tem um cartão que não foi arquivado. */
export function hasActiveCard(cards: Card[] | undefined): boolean {
  return cards?.some((card) => !card.archived) ?? false
}
