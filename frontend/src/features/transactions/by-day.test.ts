import { describe, expect, it } from 'vitest'

import type { Transaction } from '@/lib/types'

import { groupByDay } from './by-day'

function row(overrides: Partial<Transaction>): Transaction {
  return {
    id: 1,
    description: 'Mercado',
    kind: 'expense',
    amount_cents: 1000,
    date: '2026-12-31',
    category_id: 1,
    bucket: 'needs',
    payment_method: 'pix',
    card_id: null,
    goal_id: null,
    notes: '',
    installment_group: null,
    installment_number: null,
    installment_total: null,
    recurring_rule_id: null,
    recurrence_month: null,
    payment_month: '2026-12',
    payment_date: null,
    invoice_month: null,
    ...overrides,
  }
}

describe('groupByDay', () => {
  it('separa por dia, na ordem que chegou, e diz Hoje e Ontem', () => {
    const groups = groupByDay(
      [
        row({ id: 4, date: '2026-12-31' }),
        row({ id: 3, date: '2026-12-31' }),
        row({ id: 2, date: '2026-12-30' }),
        row({ id: 1, date: '2026-12-28' }),
      ],
      '2026-12-31',
    )
    expect(groups.map((group) => group.label)).toEqual(['Hoje', 'Ontem', 'Segunda-feira, 28 de dezembro'])
    expect(groups.map((group) => group.rows.length)).toEqual([2, 1, 1])
    expect(groups[0].rows.map((item) => item.id)).toEqual([4, 3])
    expect(groups.map((group) => group.date)).toEqual(['2026-12-31', '2026-12-30', '2026-12-28'])
  })

  it('em 1º de janeiro, o dia 31 de dezembro é Ontem', () => {
    expect(groupByDay([row({ date: '2026-12-31' })], '2027-01-01')[0].label).toBe('Ontem')
  })

  it('num mês futuro, o dia leva o dia da semana', () => {
    expect(groupByDay([row({ date: '2027-03-10' })], '2026-12-31')[0].label).toBe('Quarta-feira, 10 de março')
  })

  it('o total do dia são as saídas, sem o aporte na Poupança', () => {
    const [day] = groupByDay(
      [
        row({ id: 1, amount_cents: 4290 }),
        row({ id: 2, amount_cents: 1500 }),
        row({ id: 3, amount_cents: 30_000, bucket: 'savings' }),
        row({ id: 4, kind: 'income', amount_cents: 5000, bucket: null }),
      ],
      '2026-12-31',
    )
    expect(day.total).toEqual({ kind: 'expense', cents: 5790 })
  })

  it('num dia sem saída e com entrada, o total é o que entrou', () => {
    const [day] = groupByDay([row({ kind: 'income', amount_cents: 720_000, bucket: null })], '2026-12-31')
    expect(day.total).toEqual({ kind: 'income', cents: 720_000 })
  })

  it('num dia só com aporte, não há total', () => {
    const [day] = groupByDay([row({ amount_cents: 30_000, bucket: 'savings' })], '2026-12-31')
    expect(day.total).toBeNull()
  })
})
