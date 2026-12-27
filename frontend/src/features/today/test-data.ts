import type { Card } from '@/lib/types'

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
