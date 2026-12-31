import { describe, expect, it } from 'vitest'

import { transactionTotals } from '@/features/transactions/totals'

import { entriesOn, latestEntries } from './money-card'
import { entry } from './test-data'

const TODAY = '2026-11-30'

describe('as somas e os lançados de hoje', () => {
  it('as somas contam só o dia, e o aporte não é saída', () => {
    const list = [
      entry({ id: 1, amount_cents: 2_000 }),
      entry({ id: 2, kind: 'income', bucket: null, amount_cents: 10_000 }),
      entry({ id: 3, bucket: 'savings', amount_cents: 5_000 }),
      entry({ id: 4, amount_cents: 3_000, date: '2026-11-29' }),
    ]
    expect(transactionTotals(entriesOn(list, TODAY))).toEqual({
      incomeCents: 10_000,
      expenseCents: 2_000,
      savingsCents: 5_000,
    })
    expect(entriesOn(list, TODAY).map((item) => item.id)).toEqual([1, 2, 3])
  })

  it('os últimos lançados são os 3 de id maior', () => {
    const list = [4, 9, 2, 7].map((id) => entry({ id }))
    expect(latestEntries(list).map((item) => item.id)).toEqual([9, 7, 4])
    expect(latestEntries(list, 2).map((item) => item.id)).toEqual([9, 7])
  })
})
