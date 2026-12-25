import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Card } from '@/lib/types'

import { expectNoMaskSpoken } from '@/test/spoken-text'

import { CardsPage } from './CardsPage'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, cards: { ...original.api.cards, list: vi.fn() } } }
})

function card(id: number, name: string, total_cents: number, overrides: Partial<Card> = {}): Card {
  return {
    id,
    name,
    limit_cents: 500_000,
    closing_day: 20,
    due_day: 30,
    archived: false,
    paid_by_other: false,
    has_invoice_password: false,
    used_cents: total_cents,
    available_cents: 500_000 - total_cents,
    current_invoice: {
      month: '2026-12',
      closing_date: '2026-12-20',
      closing_source: 'predicted',
      due_date: '2026-12-30',
      shown_due_date: '2026-12-30',
      due_source: 'predicted',
      can_edit_closing: false,
      can_edit_due: false,
      total_cents,
      status: 'open',
      paid_cents: 0,
      remaining_cents: total_cents,
      paid_on: null,
    },
    check_dates: false,
    rule: { due_day: 30, due_offset: 0, due_shift: 'next', closing_day: 20, closing_gap: null, gap_from: null },
    rule_learned: false,
    new_rule_hits: null,
    ...overrides,
  }
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CardsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const chipTexts = () =>
  Array.from(document.querySelectorAll('[data-slot="chip"]'), (chip) => (chip.textContent ?? '').replace(/\s/g, ' '))

describe('CardsPage', () => {
  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      const partial = card(1, 'Inter', 12_345)
      vi.mocked(api.cards.list).mockResolvedValue([
        { ...partial, current_invoice: { ...partial.current_invoice, status: 'partially_paid', paid_cents: 5_000 } },
        card(2, 'Sem limite', 2_000, { limit_cents: 0 }),
        card(3, 'Crédito', -5_000),
      ])
      renderPage()
      await screen.findByText(/^As faturas atuais somam/)
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
  })

  it('avisa que a compra no cartão conta no mês em que a fatura vence', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([])
    renderPage()
    expect(
      await screen.findByText(/cada compra no cartão já conta como gasto no mês em que a fatura vence/),
    ).toBeInTheDocument()
  })

  it('a frase soma as faturas atuais; cada cartão vira um chip, na ordem da página, sem os arquivados', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([
      card(1, 'Inter', 12_345),
      card(2, 'Antigo', 5_000, { archived: true }),
      card(3, 'Nubank', 30_000),
    ])
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Cartões' })).toBeInTheDocument()
    const sentence = await screen.findByText(/^As faturas atuais somam/)
    expect(sentence).toHaveTextContent('As faturas atuais somam saída, ↓ R$ 423,45.')
    expect(sentence.querySelector('.text-expense')).not.toBeNull()
    expect(chipTexts()).toEqual(['Inter saída, ↓ R$ 123,45', 'Nubank saída, ↓ R$ 300,00'])
    expect(screen.queryByText('Faturas calculadas pelo dia de fechamento de cada cartão.')).not.toBeInTheDocument()
  })

  it('fatura zerada sai sem seta e sem cor, na frase e no chip', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([card(1, 'Inter', 0)])
    renderPage()
    const sentence = await screen.findByText(/^As faturas atuais somam/)
    expect(sentence).toHaveTextContent('As faturas atuais somam R$ 0,00.')
    expect(sentence.querySelector('.text-expense, .text-income')).toBeNull()
    expect(chipTexts()).toEqual(['Inter R$ 0,00'])
  })

  it('fatura com crédito maior que as compras mostra o crédito, sem "-R$", também na linha do limite', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([
      card(1, 'Inter', -5_000),
      card(2, 'Sem limite', -2_000, { limit_cents: 0, available_cents: 2_000 }),
    ])
    renderPage()
    expect(await screen.findByText('crédito de R$ 50,00')).toBeInTheDocument()
    expect(screen.getByText('crédito de R$ 50,00 · disponível R$ 5.050,00')).toBeInTheDocument()
    expect(screen.getAllByText('crédito de R$ 20,00')).toHaveLength(2)
    expect(screen.queryByText(/-R\$/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/-\s?R\$/)
    expect(document.body.textContent).not.toMatch(/-\d+(,\d+)?%/)
  })

  it('a linha do limite diz quanto sobra, quanto passou ou, sem limite, só o usado; nunca "-R$"', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([
      card(1, 'Inter', 100_000),
      card(2, 'Nubank', 550_000),
      card(3, 'Sem limite', 12_000, { limit_cents: 0, available_cents: -12_000 }),
    ])
    renderPage()
    expect(await screen.findByText('R$ 1.000,00 de R$ 5.000,00 · disponível R$ 4.000,00')).toBeInTheDocument()
    expect(screen.getByText('R$ 5.500,00 de R$ 5.000,00 · passou R$ 500,00 do limite')).toBeInTheDocument()
    expect(screen.getByText('R$ 120,00 usados')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/-\s?R\$/)
  })

  it('sem cartão ativo (só arquivados), o título fica simples, com a descrição', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([card(2, 'Antigo', 5_000, { archived: true })])
    renderPage()
    expect(await screen.findByText('Faturas calculadas pelo dia de fechamento de cada cartão.')).toBeInTheDocument()
    expect(screen.queryByText(/^As faturas atuais somam/)).not.toBeInTheDocument()
    expect(chipTexts()).toEqual([])
  })
})
