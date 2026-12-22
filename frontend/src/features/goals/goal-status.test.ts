import { describe, expect, it } from 'vitest'

import { isGoalLate } from './goal-status'

const TODAY = '2026-12-22'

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
})
