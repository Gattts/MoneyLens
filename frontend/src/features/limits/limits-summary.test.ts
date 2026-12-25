import { describe, expect, it } from 'vitest'

import { limitsSummary } from './limits-summary'
import { limit } from './test-data'

describe('limitsSummary', () => {
  it('sem tetos, tudo zero', () => {
    expect(limitsSummary([])).toEqual({ inside: 0, near: 0, over: 0, freeCents: 0 })
  })

  it('40% conta como dentro, 95% como perto e 112% como passou; o livre soma só o que sobra', () => {
    const limits = [
      limit({ id: 1, amount_cents: 10_000, spent_cents: 4_000, percent: 40 }),
      limit({ id: 2, amount_cents: 20_000, spent_cents: 19_000, percent: 95 }),
      limit({ id: 3, amount_cents: 25_000, spent_cents: 28_000, percent: 112 }),
    ]
    expect(limitsSummary(limits)).toEqual({ inside: 1, near: 1, over: 1, freeCents: 7_000 })
  })

  it('90% já é perto e 100% já passou, como na barra', () => {
    const limits = [
      limit({ id: 1, amount_cents: 10_000, spent_cents: 9_000, percent: 90 }),
      limit({ id: 2, amount_cents: 10_000, spent_cents: 10_000, percent: 100 }),
    ]
    expect(limitsSummary(limits)).toEqual({ inside: 0, near: 1, over: 1, freeCents: 1_000 })
  })

  it('teto inativo (por % num mês sem renda, ou de categoria arquivada) fica fora da conta', () => {
    const limits = [
      limit({ id: 1, active: false, no_income: true, amount_cents: 0, spent_cents: 5_000, percent: 0 }),
      limit({ id: 2, active: false, amount_cents: 30_000, spent_cents: 0, percent: 0 }),
    ]
    expect(limitsSummary(limits)).toEqual({ inside: 0, near: 0, over: 0, freeCents: 0 })
  })
})
