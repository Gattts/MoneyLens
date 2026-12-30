import { describe, expect, it } from 'vitest'

import { leftover, leftoverItem } from '@/features/dashboard/test-data'
import { card } from '@/features/today/test-data'
import type { LeftoverItem } from '@/lib/types'

import { hasActiveCard, payableInvoices } from './pay-invoice'

const TODAY = '2026-11-30'

/** Uma fatura da lista da sobra. A vencida entra hoje (`date`), com o dia do banco (`due_date`) para trás. */
function bill(overrides: Partial<LeftoverItem>): LeftoverItem {
  return leftoverItem({
    kind: 'invoice',
    name: 'Nubank',
    amount_cents: -30_000,
    card_id: 1,
    invoice_month: '2026-11',
    paid_by_other: false,
    status: 'closed',
    closing_date: '2026-11-26',
    prepaid_cents: 0,
    ...overrides,
  })
}

const LATE = bill({
  invoice_month: '2026-10',
  status: 'overdue',
  date: TODAY,
  due_date: '2026-11-10',
  amount_cents: -50_000,
})
const PART = bill({
  name: 'Inter',
  card_id: 2,
  invoice_month: '2026-10',
  status: 'partially_paid',
  date: TODAY,
  due_date: '2026-11-05',
  amount_cents: -10_000,
})
const SOON = bill({ name: 'Inter', card_id: 2, date: '2026-12-05', due_date: '2026-12-05', amount_cents: -20_000 })
const NEXT = bill({ date: '2026-12-10', due_date: '2026-12-10' })
const TODAYS = bill({ name: 'C6', card_id: 3, date: TODAY, due_date: TODAY, amount_cents: -5_000 })
const PREPAID = bill({
  name: 'C6',
  card_id: 3,
  status: 'open',
  date: '2026-12-14',
  due_date: '2026-12-14',
  amount_cents: 0,
})
const PAID = bill({
  name: 'C6',
  card_id: 3,
  invoice_month: '2026-10',
  status: 'paid',
  date: TODAY,
  due_date: '2026-11-12',
  amount_cents: 0,
})
const RENT = leftoverItem({})
const PAYMENT = leftoverItem({ kind: 'payment', name: 'Nubank', card_id: 1, date: '2026-12-01', amount_cents: -1_000 })

describe('payableInvoices', () => {
  it('as vencidas sem pagamento completo e as que o banco cobra a partir de hoje com algo a pagar', () => {
    const items = [NEXT, RENT, LATE, PREPAID, PAYMENT, SOON, PAID, TODAYS, PART]
    expect(payableInvoices(leftover({ items }), TODAY)).toEqual([PART, LATE, TODAYS, SOON, NEXT])
  })

  it('sem fatura a pagar, a lista é vazia', () => {
    expect(payableInvoices(leftover({ items: [RENT, PREPAID, PAYMENT] }), TODAY)).toEqual([])
  })
})

describe('hasActiveCard', () => {
  it('só com um cartão que não foi arquivado', () => {
    expect(hasActiveCard(undefined)).toBe(false)
    expect(hasActiveCard([])).toBe(false)
    expect(hasActiveCard([card({ archived: true })])).toBe(false)
    expect(hasActiveCard([card({ archived: true }), card({ id: 8, name: 'Inter' })])).toBe(true)
  })
})
