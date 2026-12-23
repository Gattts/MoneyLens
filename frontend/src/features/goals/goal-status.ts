import type { Goal } from '@/lib/types'

/** Meta atrasada: o prazo já passou (antes de hoje) e o guardado ainda não chegou ao alvo. */
export function isGoalLate(goal: Pick<Goal, 'target_date' | 'saved_cents' | 'target_cents'>, today: string): boolean {
  return goal.target_date !== null && goal.target_date < today && goal.saved_cents < goal.target_cents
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
