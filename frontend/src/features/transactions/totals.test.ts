import { describe, expect, it } from 'vitest'

import { transactionTotals } from './totals'

describe('transactionTotals', () => {
  it('soma entradas e saídas', () => {
    expect(
      transactionTotals([
        { kind: 'expense', amount_cents: 5450 },
        { kind: 'expense', amount_cents: 3200 },
        { kind: 'income', amount_cents: 720000 },
      ]),
    ).toEqual({ incomeCents: 720000, expenseCents: 8650 })
  })

  it('lista vazia dá zero nos dois', () => {
    expect(transactionTotals([])).toEqual({ incomeCents: 0, expenseCents: 0 })
  })
})
