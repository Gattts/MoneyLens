import { describe, expect, it } from 'vitest'

import { INTER, leftover, leftoverItem, PICPAY, withoutBalance } from '@/features/dashboard/test-data'
import { transactionTotals } from '@/features/transactions/totals'
import type { LeftoverItem, PendingFixa } from '@/lib/types'

import { entriesOn, fixaDetail, invoiceDetail, latestEntries, toResolve } from './money-card'
import { entry } from './test-data'

const TODAY = '2026-11-30'

const fixa = (overrides: Partial<PendingFixa>): PendingFixa => ({
  rule_id: 3,
  description: 'Internet',
  date: '2026-11-20',
  amount_cents: -9_990,
  ...overrides,
})

/** Fatura que o banco cobrou em 25/11 e que entra hoje, sem pagamento registrado. */
const OVERDUE = leftoverItem({
  date: TODAY,
  kind: 'invoice',
  name: 'Nubank',
  amount_cents: -50_000,
  card_id: 1,
  invoice_month: '2026-11',
  paid_by_other: false,
  status: 'overdue',
  due_date: '2026-11-25',
  closing_date: '2026-11-18',
  prepaid_cents: 0,
})

const keysOf = (items: LeftoverItem[], pending: PendingFixa[] = []) =>
  toResolve(leftover({ items, pending_until_today: pending }), TODAY).map((row) => row.key)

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

describe('toResolve', () => {
  it('a fixa atrasada e a de hoje entram, a de amanhã não chega pelo servidor', () => {
    const rows = toResolve(
      leftover({ items: [], pending_until_today: [fixa({}), fixa({ rule_id: 4, date: TODAY })] }),
      TODAY,
    )
    expect(rows.map((row) => [row.key, row.kind === 'fixa' && row.late])).toEqual([
      ['fixa:3:2026-11-20', true],
      ['fixa:4:2026-11-30', false],
    ])
    expect(rows.map((row) => (row.kind === 'fixa' ? fixaDetail(row.fixa, TODAY) : ''))).toEqual([
      'era para 20/11',
      'hoje',
    ])
  })

  it('a fixa atrasada entra sem saldo informado, e também com data de antes do saldo', () => {
    const pending = [fixa({})]
    expect(toResolve(withoutBalance({ items: [], pending_until_today: pending }), TODAY)).toHaveLength(1)
    const newer = leftover({
      balance: { amount_cents: 60_000, as_of: '2026-11-25', stale: false },
      items: [],
      pending_until_today: pending,
    })
    expect(toResolve(newer, TODAY).map((row) => row.key)).toEqual(['fixa:3:2026-11-20'])
  })

  it('o sétimo dia entra e o oitavo não', () => {
    const eighth = { ...PICPAY, card_id: 5, date: '2026-12-08', due_date: '2026-12-08' }
    expect(keysOf([PICPAY, eighth])).toEqual(['fatura:2:2026-11'])
  })

  it('a fatura de hoje entra', () => {
    const today = { ...PICPAY, date: TODAY, due_date: TODAY }
    expect(keysOf([today])).toEqual(['fatura:2:2026-11'])
  })

  it('fatura toda antecipada não entra', () => {
    const soon = { ...INTER, date: '2026-12-03', due_date: '2026-12-03' }
    expect(keysOf([soon])).toEqual([])
    expect(keysOf([{ ...soon, amount_cents: -10_000 }])).toEqual(['fatura:3:2026-12'])
  })

  it('fixa e lançamento previstos não entram', () => {
    expect(
      keysOf([leftoverItem({ date: '2026-12-02' }), leftoverItem({ kind: 'transaction', date: '2026-12-01' })]),
    ).toEqual([])
  })

  it('atrasadas primeiro, depois por data', () => {
    const soon = { ...PICPAY, card_id: 6, date: '2026-12-02', due_date: '2026-12-02' }
    expect(keysOf([PICPAY, soon, OVERDUE], [fixa({ rule_id: 4, date: TODAY }), fixa({ date: '2026-11-28' })])).toEqual([
      'fatura:1:2026-11',
      'fixa:3:2026-11-28',
      'fixa:4:2026-11-30',
      'fatura:6:2026-11',
      'fatura:2:2026-11',
    ])
  })
})

describe('invoiceDetail', () => {
  const upcoming = { kind: 'upcoming' as const, item: PICPAY }
  const overdue = { kind: 'overdue' as const, item: OVERDUE }
  const partial = { kind: 'overdue' as const, item: { ...OVERDUE, status: 'partially_paid' as const } }

  it.each([
    ['próxima, com a data impressa igual', upcoming, '2026-12-07', 'vence 07/12'],
    ['próxima, com a data impressa diferente', upcoming, '2026-12-06', 'vence 06/12 · o banco cobra em 07/12'],
    ['próxima, sem a data impressa', upcoming, null, 'o banco cobra em 07/12'],
    ['vencida, com a data impressa igual', overdue, '2026-11-25', 'venceu em 25/11, sem pagamento registrado'],
    [
      'paga em parte, com a data impressa diferente',
      partial,
      '2026-11-24',
      'venceu em 24/11, paga em parte · o banco cobrou em 25/11',
    ],
    ['vencida, sem a data impressa', overdue, null, 'sem pagamento registrado · o banco cobrou em 25/11'],
    ['paga em parte, sem a data impressa', partial, null, 'paga em parte · o banco cobrou em 25/11'],
  ])('%s', (_, row, shown, text) => expect(invoiceDetail(row, shown)).toBe(text))
})
