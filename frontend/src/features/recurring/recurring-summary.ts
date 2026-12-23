import type { RecurringRule } from '@/lib/types'

/** A fixa vale no mês: do mês de início ao de fim, os dois inclusive (sem fim, para sempre). */
export function isActiveIn(rule: Pick<RecurringRule, 'start_month' | 'end_month'>, month: string): boolean {
  return rule.start_month <= month && (rule.end_month === null || rule.end_month >= month)
}

/** Quanto as fixas que valem no mês somam de entrada e de saída; a frase do título de Fixas. */
export function recurringTotals(rules: RecurringRule[], month: string): { incomeCents: number; expenseCents: number } {
  const totals = { incomeCents: 0, expenseCents: 0 }
  for (const rule of rules) {
    if (!isActiveIn(rule, month)) continue
    if (rule.kind === 'income') totals.incomeCents += rule.amount_cents
    else totals.expenseCents += rule.amount_cents
  }
  return totals
}
