import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { YearSummary } from '@/lib/types'
import { expectNoMaskSpoken } from '@/test/spoken-text'

import { AnnualSection } from './AnnualSection'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, summary: { ...original.api.summary, year: vi.fn() } } }
})

const flow = (total: number) => ({ realized_cents: total, pending_cents: 0, total_cents: total })

function summary(): YearSummary {
  const month = (index: number, balance: number) => ({
    month: `2026-${String(index).padStart(2, '0')}`,
    income: flow(500_000),
    needs: flow(400_000),
    wants: flow(500_000 - 400_000 - balance),
    savings: flow(0),
    balance_cents: balance,
  })
  return {
    year: 2026,
    income: flow(1_000_000),
    needs: flow(800_000),
    wants: flow(215_000),
    savings: flow(0),
    balance_cents: -15_000,
    months: [month(1, 0), month(2, -15_000)],
    thermometer: { status: 'negative', spending_pct: 101.5, limit_pct: 80 },
  }
}

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s/g, ' ')

const chipTexts = () => Array.from(document.querySelectorAll('[data-slot="chip"]'), (chip) => text(chip))

function renderPage(path = '/anual?ano=2026') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <AnnualSection />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

// Hoje é 25/12/2026: 2025 é ano fechado; 2026 e 2027 ainda têm previsão.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-25T12:00:00'))
})
afterEach(() => vi.useRealTimers())

beforeAll(() => {
  // O gráfico mede o espaço com ResizeObserver, que o jsdom não tem.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

describe('AnnualSection', () => {
  it('Balanço anual: o saldo negativo de um mês sai com ↓ e sem "-"', async () => {
    vi.mocked(api.summary.year).mockResolvedValue(summary())
    renderPage()
    const february = (await screen.findByText('fevereiro')).closest('tr')!
    const balance = february.lastElementChild!
    expect(text(balance)).toBe('saída, ↓ R$ 150,00')
    expect(balance.firstElementChild).toHaveClass('text-expense')
    expect(text(screen.getByText('janeiro').closest('tr')!.lastElementChild)).toBe('R$ 0,00')
    expect(document.body.textContent).not.toMatch(/-\s?R\$/)
  })

  it('o ano corrente no vermelho: "Em 2026, devem faltar ↓ …", e os chips dizem Entradas e Saídas; sem poupança, sem "Investimentos"', async () => {
    vi.mocked(api.summary.year).mockResolvedValue(summary())
    renderPage()
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toBeInTheDocument()
    const sentence = await screen.findByText(/^Em 2026, devem faltar/)
    expect(sentence).toHaveTextContent('Em 2026, devem faltar ↓ R$ 150,00.')
    expect(sentence.querySelector('.text-expense')).not.toBeNull()
    expect(chipTexts()).toEqual(['Entradas ↑ R$ 10.000,00', 'Saídas ↓ R$ 10.150,00'])
  })

  it('o ano corrente com sobra: "Em 2026, devem sobrar ↑ …"; o Saídas soma necessidades e desejos, e a poupança vai no "Investimentos"', async () => {
    vi.mocked(api.summary.year).mockResolvedValue({
      ...summary(),
      income: flow(1_200_000),
      savings: flow(62_000),
      balance_cents: 123_000,
    })
    renderPage()
    const sentence = await screen.findByText(/^Em 2026, devem sobrar/)
    expect(sentence).toHaveTextContent('Em 2026, devem sobrar ↑ R$ 1.230,00.')
    expect(sentence.querySelector('.text-income')).not.toBeNull()
    expect(chipTexts()).toEqual(['Entradas ↑ R$ 12.000,00', 'Saídas ↓ R$ 10.150,00', 'Investimentos R$ 620,00'])
    expect(
      screen.getByText('Investimentos').closest('[data-slot="chip"]')!.querySelector('.text-savings'),
    ).not.toBeNull()
  })

  it('trocando de ano, a frase espera o ano novo em vez de mostrar os números do anterior', async () => {
    vi.mocked(api.summary.year).mockImplementation((year) =>
      year === 2026 ? Promise.resolve(summary()) : new Promise<YearSummary>(() => {}),
    )
    renderPage()
    await screen.findByText(/^Em 2026, devem faltar/)
    await userEvent.click(screen.getByRole('button', { name: 'Ano anterior' }))
    await vi.waitFor(() => expect(api.summary.year).toHaveBeenCalledWith(2025))
    expect(screen.queryByText(/^Em 20\d\d,/)).not.toBeInTheDocument()
    expect(chipTexts()).toEqual([])
  })

  it('ano fechado fica no passado: "Em 2025, sobraram ↑ …" e "Em 2025, faltaram ↓ …"', async () => {
    vi.mocked(api.summary.year).mockResolvedValue({ ...summary(), year: 2025, balance_cents: 50_000 })
    renderPage('/anual?ano=2025')
    expect(await screen.findByText(/^Em 2025, sobraram/)).toHaveTextContent('Em 2025, sobraram ↑ R$ 500,00.')
  })

  it('ano fechado no vermelho também fica no passado', async () => {
    vi.mocked(api.summary.year).mockResolvedValue({ ...summary(), year: 2025 })
    renderPage('/anual?ano=2025')
    expect(await screen.findByText(/^Em 2025, faltaram/)).toHaveTextContent('Em 2025, faltaram ↓ R$ 150,00.')
  })

  it('o ano que vem é só previsão: "Em 2027, devem faltar ↓ …", sem "-"', async () => {
    vi.mocked(api.summary.year).mockResolvedValue({ ...summary(), year: 2027, balance_cents: -2_095_590 })
    renderPage('/anual?ano=2027')
    const sentence = await screen.findByText(/^Em 2027, devem faltar/)
    expect(sentence).toHaveTextContent('Em 2027, devem faltar ↓ R$ 20.955,90.')
    expect(sentence.querySelector('.text-expense')).not.toBeNull()
    expect(sentence.textContent).not.toMatch(/-\s?R\$/)
  })

  it('num ano futuro, os chips também dizem Entradas, Saídas e Investimentos', async () => {
    vi.mocked(api.summary.year).mockResolvedValue({ ...summary(), year: 2027, savings: flow(62_000) })
    renderPage('/anual?ano=2027')
    await screen.findByText(/^Em 2027,/)
    expect(chipTexts()).toEqual(['Entradas ↑ R$ 10.000,00', 'Saídas ↓ R$ 10.150,00', 'Investimentos R$ 620,00'])
  })

  it('num ano que acabou, os chips ficam Entrou, Saiu e Investido', async () => {
    vi.mocked(api.summary.year).mockResolvedValue({ ...summary(), year: 2025, savings: flow(62_000) })
    renderPage('/anual?ano=2025')
    await screen.findByText(/^Em 2025,/)
    expect(chipTexts()).toEqual(['Entrou ↑ R$ 10.000,00', 'Saiu ↓ R$ 10.150,00', 'Investido R$ 620,00'])
  })

  it('um ano sem nenhum lançamento diz "Nenhum lançamento em 2025."', async () => {
    const empty = flow(0)
    vi.mocked(api.summary.year).mockResolvedValue({
      ...summary(),
      year: 2025,
      income: empty,
      needs: empty,
      wants: empty,
      savings: empty,
      balance_cents: 0,
      months: [],
    })
    renderPage('/anual?ano=2025')
    expect(await screen.findByText('Nenhum lançamento em 2025.')).toBeInTheDocument()
    expect(screen.queryByText(/sobraram|faltaram/)).not.toBeInTheDocument()
  })

  it('um ano só com investimento não diz "Nenhum lançamento"', async () => {
    const empty = flow(0)
    vi.mocked(api.summary.year).mockResolvedValue({
      ...summary(),
      year: 2025,
      income: empty,
      needs: empty,
      wants: empty,
      savings: flow(62_000),
      balance_cents: -62_000,
      months: [],
    })
    renderPage('/anual?ano=2025')
    expect(await screen.findByText(/^Em 2025,/)).toBeInTheDocument()
    expect(screen.queryByText('Nenhum lançamento em 2025.')).not.toBeInTheDocument()
    expect(chipTexts()).toContain('Investido R$ 620,00')
  })

  it('a explicação do * fica junto da tabela Mês a mês', async () => {
    vi.mocked(api.summary.year).mockResolvedValue(summary())
    renderPage()
    expect(await screen.findByText('Linhas com * ainda têm fixas a confirmar.')).toBeInTheDocument()
  })
})

describe('olho fechado', () => {
  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      vi.mocked(api.summary.year).mockResolvedValue(summary())
      renderPage()
      await screen.findByText('fevereiro')
      await screen.findByText(/^Em 2026, devem faltar/)
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
  })
})
