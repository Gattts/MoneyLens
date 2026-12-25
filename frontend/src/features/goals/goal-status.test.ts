import { describe, expect, it } from 'vitest'

import type { Goal } from '@/lib/types'

import { goalsSummary, isGoalLate } from './goal-status'

const TODAY = '2026-12-22'

type GoalFields = Pick<Goal, 'archived' | 'saved_cents' | 'target_cents' | 'target_date'>
const goal = (overrides: Partial<GoalFields>): GoalFields => ({
  archived: false,
  saved_cents: 20_000,
  target_cents: 100_000,
  target_date: null,
  ...overrides,
})

describe('goalsSummary', () => {
  it('sem metas, tudo zero', () => {
    expect(goalsSummary([], TODAY)).toEqual({ savedCents: 0, count: 0, lateCount: 0 })
  })

  it('soma o guardado e conta as metas e as atrasadas, sem as arquivadas', () => {
    const goals = [
      goal({ saved_cents: 20_000 }),
      goal({ saved_cents: 5_000, target_date: '2026-11-30' }),
      goal({ saved_cents: 1_000, target_date: '2026-12-05' }),
      goal({ saved_cents: 99_000, target_date: '2026-01-31', archived: true }),
    ]
    expect(goalsSummary(goals, TODAY)).toEqual({ savedCents: 26_000, count: 3, lateCount: 1 })
  })
})

describe('isGoalLate', () => {
  it('prazo vencido sem chegar ao alvo: atrasada', () => {
    expect(isGoalLate({ target_date: '2026-11-30', saved_cents: 100, target_cents: 1000 }, TODAY)).toBe(true)
  })

  it('prazo vencido com o alvo atingido: não', () => {
    expect(isGoalLate({ target_date: '2026-11-30', saved_cents: 1000, target_cents: 1000 }, TODAY)).toBe(false)
  })

  it('sem prazo: não', () => {
    expect(isGoalLate({ target_date: null, saved_cents: 0, target_cents: 1000 }, TODAY)).toBe(false)
  })

  it('prazo hoje: ainda não', () => {
    expect(isGoalLate({ target_date: TODAY, saved_cents: 0, target_cents: 1000 }, TODAY)).toBe(false)
  })

  it('conta pelo mês, como o ritmo: com o prazo neste mês, ainda não atrasou, mesmo com o dia já passado', () => {
    expect(isGoalLate({ target_date: '2026-12-01', saved_cents: 0, target_cents: 1000 }, TODAY)).toBe(false)
  })

  it('o prazo no último dia do mês passado já conta como atrasada', () => {
    expect(isGoalLate({ target_date: '2026-11-30', saved_cents: 0, target_cents: 1000 }, '2026-12-01')).toBe(true)
  })
})
