import { describe, expect, it } from 'vitest'

import type { RecurringRule } from '@/lib/types'

import { isActiveIn, recurringTotals } from './recurring-summary'

function rule(overrides: Partial<RecurringRule>): RecurringRule {
  return {
    id: 1,
    description: 'Aluguel',
    kind: 'expense',
    amount_cents: 150_000,
    category_id: 1,
    bucket: 'needs',
    day_of_month: 5,
    payment_method: 'pix',
    card_id: null,
    start_month: '2026-01',
    end_month: null,
    notes: '',
    ...overrides,
  }
}

describe('isActiveIn', () => {
  it('vale do mês de início ao de fim, os dois inclusive; sem fim, vale para sempre', () => {
    const bounded = rule({ start_month: '2026-03', end_month: '2026-06' })
    expect(isActiveIn(bounded, '2026-02')).toBe(false)
    expect(isActiveIn(bounded, '2026-03')).toBe(true)
    expect(isActiveIn(bounded, '2026-06')).toBe(true)
    expect(isActiveIn(bounded, '2026-07')).toBe(false)
    expect(isActiveIn(rule({ start_month: '2020-01' }), '2030-12')).toBe(true)
  })
})

describe('recurringTotals', () => {
  it('sem fixas, zero', () => {
    expect(recurringTotals([], '2026-12')).toEqual({ incomeCents: 0, expenseCents: 0, savingsCents: 0 })
  })

  it('soma entradas e saídas das fixas ativas no mês; o aporte na Poupança fica à parte', () => {
    const rules = [
      rule({ id: 1, description: 'Salário', kind: 'income', amount_cents: 500_000, bucket: null }),
      rule({ id: 2, description: 'Aluguel', amount_cents: 150_000, start_month: '2025-06' }),
      rule({ id: 3, description: 'Internet', amount_cents: 10_000, start_month: '2026-12', end_month: '2026-12' }),
      rule({ id: 4, description: 'Aporte', amount_cents: 30_000, bucket: 'savings' }),
    ]
    expect(recurringTotals(rules, '2026-12')).toEqual({
      incomeCents: 500_000,
      expenseCents: 160_000,
      savingsCents: 30_000,
    })
  })

  it('a fixa encerrada antes do mês e a que começa depois dele ficam fora', () => {
    const rules = [
      rule({ id: 1, description: 'Academia', amount_cents: 9_000, end_month: '2026-11' }),
      rule({ id: 2, description: 'Curso', amount_cents: 40_000, start_month: '2027-01' }),
    ]
    expect(recurringTotals(rules, '2026-12')).toEqual({ incomeCents: 0, expenseCents: 0, savingsCents: 0 })
  })
})
