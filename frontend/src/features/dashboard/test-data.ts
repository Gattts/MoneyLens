import type { Leftover, LeftoverItem, MonthSummary, PendingOccurrence } from '@/lib/types'

/**
 * O critério de sucesso da spec, com dados inventados. Hoje é 30/11/2026; o salário cai em 25/12; o saldo é R$ 600,00;
 * saem a fatura do PicPay (07/12) e o Aluguel (10/12); a fatura aberta do Inter (14/12) já foi antecipada.
 */
export function leftoverItem(overrides: Partial<LeftoverItem>): LeftoverItem {
  return {
    date: '2026-12-10',
    kind: 'recurring',
    name: 'Aluguel',
    amount_cents: -45_000,
    balance_after_cents: -15_000,
    card_id: null,
    invoice_month: null,
    paid_by_other: null,
    status: null,
    due_date: null,
    closing_date: null,
    prepaid_cents: null,
    ...overrides,
  }
}

export const PICPAY = leftoverItem({
  date: '2026-12-07',
  kind: 'invoice',
  name: 'PicPay',
  amount_cents: -30_000,
  balance_after_cents: 30_000,
  card_id: 2,
  invoice_month: '2026-11',
  paid_by_other: false,
  status: 'closed',
  due_date: '2026-12-07',
  closing_date: '2026-11-26',
  prepaid_cents: 0,
})
export const RENT = leftoverItem({})
export const INTER = leftoverItem({
  date: '2026-12-14',
  kind: 'invoice',
  name: 'Inter',
  amount_cents: 0,
  balance_after_cents: -15_000,
  card_id: 3,
  invoice_month: '2026-12',
  paid_by_other: false,
  status: 'open',
  due_date: '2026-12-14',
  closing_date: '2026-12-05',
  prepaid_cents: 40_000,
})

export function leftover(overrides: Partial<Leftover> = {}): Leftover {
  return {
    horizon: '2026-12-24',
    salary: { description: 'Salário', amount_cents: 200_000, next_date: '2026-12-25', last_date: null },
    balance: { amount_cents: 60_000, as_of: '2026-11-30', stale: false },
    today_cents: 60_000,
    end_cents: -15_000,
    first_negative: { date: '2026-12-10', kind: 'recurring', name: 'Aluguel', balance_cents: -15_000 },
    items: [PICPAY, RENT, INTER],
    outflow_cents: 75_000,
    low: false,
    low_threshold_cents: 20_000,
    pending_until_today: [],
    ...overrides,
  }
}

/** Sem saldo informado: a lista sem o saldo de cada linha e sem fim, primeiro negativo ou "pouco". */
export function withoutBalance(overrides: Partial<Leftover> = {}): Leftover {
  return leftover({
    balance: null,
    today_cents: null,
    end_cents: null,
    first_negative: null,
    items: [PICPAY, RENT, INTER].map((item) => ({ ...item, balance_after_cents: null })),
    ...overrides,
  })
}

/** Uma fixa a confirmar do resumo do mês (`summary.pending`): o valor vem positivo, e o `kind` diz a direção. */
export function occurrence(overrides: Partial<PendingOccurrence> = {}): PendingOccurrence {
  return {
    rule_id: 1,
    description: 'Streaming',
    kind: 'expense',
    amount_cents: 4_590,
    date: '2026-11-28',
    category_id: 1,
    bucket: 'wants',
    payment_method: 'pix',
    card_id: null,
    payment_month: '2026-11',
    ...overrides,
  }
}

const FLOW = { realized_cents: 0, pending_cents: 0, total_cents: 0 }

/** Um resumo do mês vazio: sem receitas, gastos, fixas a confirmar nem compras para depois. */
export function monthSummary(overrides: Partial<MonthSummary> = {}): MonthSummary {
  return {
    month: '2026-11',
    income: FLOW,
    needs: FLOW,
    wants: FLOW,
    savings: FLOW,
    balance_cents: 0,
    realized_balance_cents: 0,
    budget: [],
    thermometer: { status: 'no_data', spending_pct: null, limit_pct: 80 },
    by_category: [],
    pending: [],
    deferred: [],
    ...overrides,
  }
}
