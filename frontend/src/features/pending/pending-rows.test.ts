import { describe, expect, it } from 'vitest'

import { INTER, leftover, leftoverItem, occurrence, PICPAY, withoutBalance } from '@/features/dashboard/test-data'
import type { LeftoverItem, PendingFixa } from '@/lib/types'

import { cardFixasUntil, fixaDetail, invoiceDetail, pendingRows, signedCents } from './pending-rows'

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
  pendingRows(leftover({ items, pending_until_today: pending }), [], TODAY).map((row) => row.key)

describe('pendingRows', () => {
  it('a fixa atrasada e a de hoje entram, a de amanhã não chega pelo servidor', () => {
    const rows = pendingRows(
      leftover({ items: [], pending_until_today: [fixa({}), fixa({ rule_id: 4, date: TODAY })] }),
      [],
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
    expect(pendingRows(withoutBalance({ items: [], pending_until_today: pending }), [], TODAY)).toHaveLength(1)
    const newer = leftover({
      balance: { amount_cents: 60_000, as_of: '2026-11-25', stale: false },
      items: [],
      pending_until_today: pending,
    })
    expect(pendingRows(newer, [], TODAY).map((row) => row.key)).toEqual(['fixa:3:2026-11-20'])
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

  it('a fatura vencida vem antes das fixas atrasadas, mesmo com data depois delas: ela cobra juros', () => {
    const late = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'].map((date, index) =>
      fixa({ rule_id: 10 + index, date }),
    )
    // A fatura venceu em 25/11, depois das quatro fixas: sem a regra, ela ficaria atrás do "Ver mais".
    expect(keysOf([OVERDUE], late)).toEqual([
      'fatura:1:2026-11',
      'fixa:10:2026-11-10',
      'fixa:11:2026-11-11',
      'fixa:12:2026-11-12',
      'fixa:13:2026-11-13',
    ])
  })

  it('com fixa no cartão atrasada, fatura vencida e fatura dos próximos dias juntas: a vencida, as atrasadas, o resto', () => {
    const lateCard = occurrence({ rule_id: 7, date: '2026-11-10', payment_method: 'credit_card', card_id: 1 })
    const todayCard = occurrence({ rule_id: 8, date: TODAY, payment_method: 'credit_card', card_id: 1 })
    const rows = pendingRows(
      leftover({ items: [PICPAY, OVERDUE], pending_until_today: [fixa({ rule_id: 4, date: TODAY }), fixa({})] }),
      [todayCard, lateCard],
      TODAY,
    )
    // A fixa no cartão atrasada (10/11) é a mais antiga, e mesmo assim fica atrás da fatura vencida (25/11).
    expect(rows.map((row) => row.key)).toEqual([
      'fatura:1:2026-11',
      'fixaCartao:7:2026-11-10',
      'fixa:3:2026-11-20',
      'fixa:4:2026-11-30',
      'fixaCartao:8:2026-11-30',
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

describe('as fixas no cartão', () => {
  it('a fixa no cartão atrasada entra entre as atrasadas, pela data', () => {
    const card = occurrence({
      rule_id: 7,
      description: 'Streaming',
      date: '2026-11-28',
      payment_method: 'credit_card',
      card_id: 1,
    })
    const rows = pendingRows(
      leftover({ items: [], pending_until_today: [fixa({ date: '2026-11-29' })] }),
      [card],
      TODAY,
    )
    expect(rows.map((row) => row.key)).toEqual(['fixaCartao:7:2026-11-28', 'fixa:3:2026-11-29'])
    expect(rows[0]).toMatchObject({ kind: 'cardFixa', late: true })
  })

  it('a fixa no cartão de hoje entra depois das atrasadas, sem atraso', () => {
    const card = occurrence({ rule_id: 7, date: TODAY, payment_method: 'credit_card', card_id: 1 })
    const rows = pendingRows(leftover({ items: [], pending_until_today: [fixa({})] }), [card], TODAY)
    expect(rows.map((row) => row.key)).toEqual(['fixa:3:2026-11-20', 'fixaCartao:7:2026-11-30'])
    expect(rows[1]).toMatchObject({ kind: 'cardFixa', late: false })
  })

  it('cardFixasUntil junta o mês atual e o anterior, só as do cartão até hoje, sem repetir', () => {
    const prev = occurrence({ rule_id: 1, date: '2026-10-31', payment_method: 'credit_card', card_id: 1 })
    const later = occurrence({ rule_id: 2, date: '2026-12-01', payment_method: 'credit_card', card_id: 1 })
    const pix = occurrence({ rule_id: 3, date: '2026-11-10', payment_method: 'pix' })
    expect(cardFixasUntil(TODAY, [[prev, pix, later], [prev]])).toEqual([prev])
  })

  it('cardFixasUntil traz a de hoje, e a mesma regra a confirmar em dois meses entra duas vezes', () => {
    const today = occurrence({ rule_id: 7, date: TODAY, payment_method: 'credit_card', card_id: 1 })
    const october = occurrence({ rule_id: 7, date: '2026-10-30', payment_method: 'credit_card', card_id: 1 })
    expect(cardFixasUntil(TODAY, [[today], [october]])).toEqual([today, october])
  })

  it('signedCents deixa a saída negativa e a entrada positiva', () => {
    expect(signedCents({ kind: 'expense', amount_cents: 4_500 })).toBe(-4_500)
    expect(signedCents({ kind: 'income', amount_cents: 4_500 })).toBe(4_500)
  })
})
