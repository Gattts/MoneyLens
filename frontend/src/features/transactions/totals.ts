import { entryTone } from '@/lib/money'
import type { Transaction } from '@/lib/types'

/**
 * O que entrou, o que saiu e o que foi para a Poupança numa lista de lançamentos (a do mês, pela data, sem filtros).
 * Guardar não é gastar: o aporte fica fora do que saiu.
 */
export function transactionTotals(list: Pick<Transaction, 'kind' | 'bucket' | 'amount_cents'>[]): {
  incomeCents: number
  expenseCents: number
  savingsCents: number
} {
  const totals = { incomeCents: 0, expenseCents: 0, savingsCents: 0 }
  for (const entry of list) {
    const tone = entryTone(entry)
    if (tone === 'income') totals.incomeCents += entry.amount_cents
    else if (tone === 'savings') totals.savingsCents += entry.amount_cents
    else totals.expenseCents += entry.amount_cents
  }
  return totals
}
