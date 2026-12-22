import type { Goal } from '@/lib/types'

/** Meta atrasada: o prazo já passou (antes de hoje) e o guardado ainda não chegou ao alvo. */
export function isGoalLate(goal: Pick<Goal, 'target_date' | 'saved_cents' | 'target_cents'>, today: string): boolean {
  return goal.target_date !== null && goal.target_date < today && goal.saved_cents < goal.target_cents
}
