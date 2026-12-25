import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { InvoiceDatesForm } from '@/features/dashboard/InvoiceDatesForm'
import { LimitForm } from '@/features/limits/LimitForm'
import { TransactionForm } from '@/features/transactions/TransactionForm'
import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Card, Category, InvoiceSummary, SpendingLimit, Transaction } from '@/lib/types'

// Review Focus 3: com o olho fechado, os campos e os textos de ajuda dos formulários continuam com o valor real.
// A exceção é só para onde a pessoa digita ou edita um valor (spec 8.7): no "Conferir datas" ela edita datas, e o
// valor da compra que muda de fatura é detalhe, então fica escondido.

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      limits: { ...original.api.limits, suggestion: vi.fn() },
      cards: { ...original.api.cards, saveDates: vi.fn(), previewDates: vi.fn() },
    },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ')

const MERCADO = {
  id: 1,
  name: 'Mercado',
  icon: '🛒',
  description: '',
  kind: 'expense',
  default_bucket: 'needs',
  archived: false,
} as Category
const CARDS = [{ id: 7, name: 'Nubank', archived: false }] as Card[]

afterEach(() => setValuesHidden(false))

describe('com o olho fechado, os formulários mostram o valor real', () => {
  it('lançamento na edição: o campo Valor vem com o valor real', () => {
    setValuesHidden(true)
    const initial = {
      id: 5,
      description: 'Aluguel',
      kind: 'expense',
      amount_cents: 123_456,
      date: '2026-10-10',
      category_id: 1,
      bucket: 'needs',
      payment_method: 'pix',
      card_id: null,
      goal_id: null,
      notes: '',
    } as Transaction
    render(
      <TransactionForm
        categories={[MERCADO]}
        cards={CARDS}
        goals={[]}
        defaultDate="2026-10-27"
        initial={initial}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByLabelText('Valor')).toHaveValue('1.234,56')
  })

  it('lançamento novo: a divisão das parcelas mostra os valores', async () => {
    setValuesHidden(true)
    const user = userEvent.setup()
    render(
      <TransactionForm
        categories={[MERCADO]}
        cards={CARDS}
        goals={[]}
        defaultDate="2026-10-27"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    await user.type(screen.getByLabelText('Valor'), '100,00')
    await user.selectOptions(screen.getByLabelText('Forma de pagamento'), 'pix')
    await user.clear(screen.getByLabelText('Parcelas'))
    await user.type(screen.getByLabelText('Parcelas'), '3')
    expect(screen.getByText('3× de R$ 33,33 (a primeira de R$ 33,34)')).toBeInTheDocument()
  })

  it('teto em reais: o campo e a sugestão mostram os valores', async () => {
    setValuesHidden(true)
    vi.mocked(api.limits.suggestion).mockResolvedValue({
      income_cents: 500_000,
      suggested_cents: 40_000,
      suggested_percent: 8,
      low_cents: 30_000,
      high_cents: 45_000,
      months: 3,
    })
    const limit = {
      id: 9,
      category_id: 1,
      name: 'Mercado',
      icon: '🛒',
      amount_cents: 50_000,
      income_percent: null,
      income_cents: 500_000,
      no_income: false,
      spent_cents: 0,
      percent: 0,
      p50_cents: null,
      will_exceed: false,
      active: true,
    } as SpendingLimit
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LimitForm initial={limit} categories={[MERCADO]} onSubmit={vi.fn()} onCancel={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(screen.getByLabelText('Valor do teto')).toHaveValue('500,00')
    expect(plain((await screen.findByText(/^Sugestão/)).textContent)).toBe(
      'Sugestão: R$ 400,00 · você costuma gastar R$ 300,00–R$ 450,00',
    )
  })

  it('conferir datas: a compra que muda de fatura esconde o valor, porque ali a pessoa edita datas', async () => {
    setValuesHidden(true)
    vi.mocked(api.cards.previewDates).mockResolvedValue({
      open_before: '2027-01',
      open_after: '2027-01',
      moved: [
        {
          id: 1,
          description: 'Mercado',
          date: '2027-01-04',
          amount_cents: 12_000,
          from_month: '2027-01',
          to_month: '2027-02',
        },
      ],
    })
    const card = {
      id: 7,
      name: 'Inter',
      rule: { due_day: 12, due_offset: 0, due_shift: 'next', closing_day: 5, closing_gap: null, gap_from: null },
    } as Card
    const invoice = {
      month: '2027-01',
      closing_date: '2027-01-05',
      closing_source: 'predicted',
      due_date: '2027-01-12',
      shown_due_date: '2027-01-12',
      due_source: 'predicted',
      can_edit_closing: true,
      can_edit_due: true,
      status: 'open',
    } as InvoiceSummary
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <InvoiceDatesForm card={card} invoice={invoice} onDone={vi.fn()} />
      </QueryClientProvider>,
    )
    fireEvent.change(screen.getByLabelText('Melhor dia de compra (fechamento)'), { target: { value: '2027-01-04' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(plain((await screen.findByText(/^Mercado 04\/01/)).textContent)).toBe(
      'Mercado 04/01 (R$ •••••valor oculto) vai para a fatura de fevereiro de 2027',
    )
  })
})
