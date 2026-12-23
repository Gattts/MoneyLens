import type { Transaction } from '@/lib/types'

/** O que entrou e o que saiu numa lista de lançamentos (a do mês, pela data, sem filtros). */
export function transactionTotals(list: Pick<Transaction, 'kind' | 'amount_cents'>[]): {
  incomeCents: number
  expenseCents: number
} {
  let incomeCents = 0
  let expenseCents = 0
  for (const { kind, amount_cents } of list) {
    if (kind === 'income') incomeCents += amount_cents
    else expenseCents += amount_cents
  }
  return { incomeCents, expenseCents }
}
