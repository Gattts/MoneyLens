import type { Card, Invoice, Transaction } from '@/lib/types'

/** Um cartão como os de `/cards`: fecha no dia 5, vence no 12 e tem a fatura de outubro aberta, com datas editáveis. */
export function card(overrides: Partial<Card> = {}): Card {
  return {
    id: 7,
    name: 'Roxinho',
    limit_cents: 500_000,
    closing_day: 5,
    due_day: 12,
    archived: false,
    paid_by_other: false,
    has_invoice_password: false,
    used_cents: 120_000,
    available_cents: 380_000,
    check_dates: false,
    rule: { due_day: 12, due_offset: 0, due_shift: 'next', closing_day: 5, closing_gap: null, gap_from: null },
    rule_learned: false,
    new_rule_hits: null,
    current_invoice: {
      month: '2026-10',
      closing_date: '2026-10-05',
      closing_source: 'predicted',
      due_date: '2026-10-12',
      shown_due_date: '2026-10-12',
      due_source: 'predicted',
      can_edit_closing: true,
      can_edit_due: true,
      total_cents: 99_900,
      status: 'open',
      paid_cents: 0,
      remaining_cents: 99_900,
      paid_on: null,
    },
    ...overrides,
  }
}

/** Um lançamento de 30/11/2026 (o "hoje" das fixtures da sobra): R$ 20,00 de padaria no Pix. */
export function entry(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 1,
    description: 'Padaria',
    kind: 'expense',
    amount_cents: 2_000,
    date: '2026-11-30',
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
    payment_month: '2026-11',
    payment_date: null,
    invoice_month: null,
    ...overrides,
  }
}

/** A fatura de novembro do PicPay, que o banco cobra em 07/12 (o `PICPAY` das fixtures da sobra), sem pagamento. */
export function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    card_id: 2,
    month: '2026-11',
    closing_date: '2026-11-26',
    closing_source: 'predicted',
    due_date: '2026-12-07',
    shown_due_date: '2026-12-07',
    due_source: 'predicted',
    can_edit_closing: false,
    can_edit_due: false,
    also_due: [],
    period_start: '2026-10-26',
    period_end: '2026-11-25',
    total_cents: 30_000,
    status: 'closed',
    paid_cents: 0,
    remaining_cents: 30_000,
    paid_on: null,
    transactions: [],
    payments: [],
    neighbors: [],
    ...overrides,
  }
}
