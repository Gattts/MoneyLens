import { describe, expect, it } from 'vitest'

import { transactionTotals } from './totals'

describe('transactionTotals', () => {
  it('soma entradas e saídas; o que foi para a Poupança fica à parte, como investido', () => {
    expect(
      transactionTotals([
        { kind: 'expense', bucket: 'needs', amount_cents: 5450 },
        { kind: 'expense', bucket: 'wants', amount_cents: 3200 },
        { kind: 'expense', bucket: 'savings', amount_cents: 50000 },
        { kind: 'income', bucket: null, amount_cents: 720000 },
      ]),
    ).toEqual({ incomeCents: 720000, expenseCents: 8650, savingsCents: 50000 })
  })

  it('lista vazia dá zero nos três', () => {
    expect(transactionTotals([])).toEqual({ incomeCents: 0, expenseCents: 0, savingsCents: 0 })
  })
})
