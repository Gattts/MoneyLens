import { monthOf } from '@/lib/dates'
import type { Goal } from '@/lib/types'

/**
 * Meta atrasada: o mês da data-alvo já passou e o guardado ainda não chegou ao alvo. Conta pelo mês, como o ritmo
 * ("Guarde R$ 500,00 por mês até dez/2026"): com o prazo neste mês, ainda dá tempo.
 */
export function isGoalLate(goal: Pick<Goal, 'target_date' | 'saved_cents' | 'target_cents'>, today: string): boolean {
  return goal.target_date !== null && monthOf(goal.target_date) < monthOf(today) && goal.saved_cents < goal.target_cents
}

/** O guardado nas metas abertas, quantas são e quantas estão atrasadas; a frase do título de Metas. */
export function goalsSummary(
  goals: Pick<Goal, 'archived' | 'saved_cents' | 'target_cents' | 'target_date'>[],
  today: string,
): { savedCents: number; count: number; lateCount: number } {
  const open = goals.filter((goal) => !goal.archived)
  return {
    savedCents: open.reduce((sum, goal) => sum + goal.saved_cents, 0),
    count: open.length,
    lateCount: open.filter((goal) => isGoalLate(goal, today)).length,
  }
}
