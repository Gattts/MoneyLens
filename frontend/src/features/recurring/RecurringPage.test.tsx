import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { MonthSummary, RecurringRule } from '@/lib/types'
import { expectNoMaskSpoken, spokenText } from '@/test/spoken-text'

import { RecurringPage } from './RecurringPage'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      recurring: { ...original.api.recurring, list: vi.fn() },
      summary: { ...original.api.summary, month: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn() },
    },
  }
})

function rule(overrides: Partial<RecurringRule>): RecurringRule {
  return {
    id: 1,
    description: 'Aluguel',
    kind: 'expense',
    amount_cents: 150_000,
    category_id: 1,
    bucket: 'needs',
    day_of_month: 5,
    payment_method: 'pix',
    card_id: null,
    start_month: '2026-01',
    end_month: null,
    notes: '',
    ...overrides,
  }
}

const SALARY = rule({ id: 1, description: 'Salário', kind: 'income', amount_cents: 500_000, bucket: null })
const ENDED = rule({ id: 4, description: 'Academia', amount_cents: 9_000, end_month: '2026-11' })

function summary(pending: number): MonthSummary {
  const flow = { realized_cents: 0, pending_cents: 0, total_cents: 0 }
  return {
    month: '2026-12',
    income: flow,
    needs: flow,
    wants: flow,
    savings: flow,
    balance_cents: 0,
    realized_balance_cents: 0,
    budget: [],
    thermometer: { status: 'no_data', spending_pct: null, limit_pct: 80 },
    by_category: [],
    pending: Array.from({ length: pending }, () => ({})) as MonthSummary['pending'],
    deferred: [],
  }
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <RecurringPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const chipTexts = () =>
  Array.from(document.querySelectorAll('[data-slot="chip"]'), (chip) => (chip.textContent ?? '').replace(/\s/g, ' '))

describe('RecurringPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T12:00:00'))
    vi.mocked(api.recurring.list)
      .mockReset()
      .mockResolvedValue([
        SALARY,
        rule({ id: 2, description: 'Aluguel', amount_cents: 150_000 }),
        rule({ id: 3, description: 'Internet', amount_cents: 10_000 }),
        ENDED,
      ])
    vi.mocked(api.summary.month).mockReset().mockResolvedValue(summary(2))
    vi.mocked(api.categories.list).mockReset().mockResolvedValue([])
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
  })
  afterEach(() => vi.useRealTimers())

  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      renderPage()
      await screen.findByText(/em fixas de saída por mês\.$/)
      await screen.findByText('Aluguel')
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
  })
  it('a frase soma as fixas de saída ativas no mês; os chips mostram entradas, saídas e quantas faltam confirmar', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Fixas' })).toBeInTheDocument()
    const sentence = await screen.findByText(/em fixas de saída por mês\.$/)
    expect(sentence).toHaveTextContent('↓ R$ 1.600,00 em fixas de saída por mês.')
    expect(sentence.querySelector('.text-expense')).not.toBeNull()
    await vi.waitFor(() =>
      expect(chipTexts()).toEqual(['Entradas ↑ R$ 5.000,00', 'Saídas ↓ R$ 1.600,00', 'A confirmar 2']),
    )
    expect(api.summary.month).toHaveBeenCalledWith('2026-12')
  })

  it('o leitor de tela ouve a direção uma vez só, nos chips e na frase', async () => {
    renderPage()
    const sentence = await screen.findByText(/em fixas de saída por mês\.$/)
    await vi.waitFor(() => expect(chipTexts()).toHaveLength(3))
    expect(spokenText(document.body)).not.toMatch(/Saídas? saída|Entradas? entrada/)
    expect(spokenText(sentence).trim()).toBe('R$ 1.600,00 em fixas de saída por mês.')
  })

  it('o aporte na Poupança fica fora da frase e das saídas: vai no chip "Investimentos" e na linha, na cor do grupo', async () => {
    vi.mocked(api.recurring.list).mockResolvedValue([
      SALARY,
      rule({ id: 2, description: 'Aluguel', amount_cents: 150_000 }),
      rule({ id: 5, description: 'Aporte', amount_cents: 30_000, bucket: 'savings' }),
    ])
    renderPage()
    const sentence = await screen.findByText(/em fixas de saída por mês\.$/)
    expect(sentence).toHaveTextContent('↓ R$ 1.500,00 em fixas de saída por mês.')
    await vi.waitFor(() =>
      expect(chipTexts()).toEqual([
        'Entradas ↑ R$ 5.000,00',
        'Saídas ↓ R$ 1.500,00',
        'Investimentos R$ 300,00',
        'A confirmar 2',
      ]),
    )
    const chip = screen.getByText('Investimentos').closest('[data-slot="chip"]')!
    expect(chip.querySelector('.text-savings')).not.toBeNull()
    const line = screen.getByText('Aporte').closest('tr')!
    expect(within(line).getByText('R$ 300,00').closest('.text-savings')).not.toBeNull()
    expect(line.textContent).not.toMatch(/[↑↓]/)
  })

  it('só com fixas de entrada: "Nenhuma fixa de saída neste mês.", e a saída zerada fica sem cor', async () => {
    vi.mocked(api.recurring.list).mockResolvedValue([SALARY])
    vi.mocked(api.summary.month).mockResolvedValue(summary(0))
    renderPage()
    expect(await screen.findByText('Nenhuma fixa de saída neste mês.')).toBeInTheDocument()
    await vi.waitFor(() => expect(api.summary.month).toHaveBeenCalled())
    expect(chipTexts()).toEqual(['Entradas ↑ R$ 5.000,00', 'Saídas R$ 0,00'])
  })

  it('sem fixa ativa no mês, o título fica simples, com a descrição (que fala do Início)', async () => {
    vi.mocked(api.recurring.list).mockResolvedValue([ENDED])
    renderPage()
    expect(
      await screen.findByText(
        'Receitas e despesas que se repetem todo mês. Elas aparecem como previstas no Início até você confirmar.',
      ),
    ).toBeInTheDocument()
    expect(chipTexts()).toEqual([])
  })
})
