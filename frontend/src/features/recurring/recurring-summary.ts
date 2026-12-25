import { entryTone } from '@/lib/money'
import type { RecurringRule } from '@/lib/types'

/** A fixa vale no mês: do mês de início ao de fim, os dois inclusive (sem fim, para sempre). */
export function isActiveIn(rule: Pick<RecurringRule, 'start_month' | 'end_month'>, month: string): boolean {
  return rule.start_month <= month && (rule.end_month === null || rule.end_month >= month)
}

/**
 * Quanto as fixas que valem no mês somam de entrada, de saída e de aporte na Poupança; a frase do título de Fixas.
 * Guardar não é gastar: o aporte fica fora das saídas.
 */
export function recurringTotals(
  rules: RecurringRule[],
  month: string,
): { incomeCents: number; expenseCents: number; savingsCents: number } {
  const totals = { incomeCents: 0, expenseCents: 0, savingsCents: 0 }
  for (const rule of rules) {
    if (!isActiveIn(rule, month)) continue
    const tone = entryTone(rule)
    if (tone === 'income') totals.incomeCents += rule.amount_cents
    else if (tone === 'savings') totals.savingsCents += rule.amount_cents
    else totals.expenseCents += rule.amount_cents
  }
  return totals
}
