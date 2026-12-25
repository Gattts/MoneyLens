import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import type { YearSummary } from '@/lib/types'

import { AnnualPage } from './AnnualPage'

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
        <AnnualPage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

beforeAll(() => {
  // O gráfico mede o espaço com ResizeObserver, que o jsdom não tem.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

describe('AnnualPage', () => {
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

  it('ano no vermelho: "Em 2026, faltaram ↓ …", e os chips mostram o que entrou e o que saiu; sem poupança, sem "Investido"', async () => {
    vi.mocked(api.summary.year).mockResolvedValue(summary())
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Balanço anual' })).toBeInTheDocument()
    const sentence = await screen.findByText(/^Em 2026, faltaram/)
    expect(sentence).toHaveTextContent('Em 2026, faltaram saída, ↓ R$ 150,00.')
    expect(sentence.querySelector('.text-expense')).not.toBeNull()
    expect(chipTexts()).toEqual(['Entrou entrada, ↑ R$ 10.000,00', 'Saiu saída, ↓ R$ 10.150,00'])
  })

  it('ano com sobra: "Em 2026, sobraram ↑ …"; o Saiu soma necessidades e desejos, e a poupança vai no "Investido"', async () => {
    vi.mocked(api.summary.year).mockResolvedValue({
      ...summary(),
      income: flow(1_200_000),
      savings: flow(62_000),
      balance_cents: 123_000,
    })
    renderPage()
    const sentence = await screen.findByText(/^Em 2026, sobraram/)
    expect(sentence).toHaveTextContent('Em 2026, sobraram entrada, ↑ R$ 1.230,00.')
    expect(sentence.querySelector('.text-income')).not.toBeNull()
    expect(chipTexts()).toEqual(['Entrou entrada, ↑ R$ 12.000,00', 'Saiu saída, ↓ R$ 10.150,00', 'Investido R$ 620,00'])
    expect(screen.getByText('Investido').closest('[data-slot="chip"]')!.querySelector('.text-savings')).not.toBeNull()
  })

  it('trocando de ano, a frase espera o ano novo em vez de mostrar os números do anterior', async () => {
    vi.mocked(api.summary.year).mockImplementation((year) =>
      year === 2026 ? Promise.resolve(summary()) : new Promise<YearSummary>(() => {}),
    )
    renderPage()
    await screen.findByText(/^Em 2026, faltaram/)
    await userEvent.click(screen.getByRole('button', { name: 'Ano anterior' }))
    await vi.waitFor(() => expect(api.summary.year).toHaveBeenCalledWith(2025))
    expect(screen.queryByText(/^Em 20\d\d,/)).not.toBeInTheDocument()
    expect(chipTexts()).toEqual([])
  })

  it('a explicação do * fica junto da tabela Mês a mês', async () => {
    vi.mocked(api.summary.year).mockResolvedValue(summary())
    renderPage()
    expect(await screen.findByText('Linhas com * ainda têm fixas a confirmar.')).toBeInTheDocument()
  })
})
