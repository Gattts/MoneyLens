import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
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
    render(
      <MemoryRouter initialEntries={['/anual?ano=2026']}>
        <QueryClientProvider client={new QueryClient()}>
          <AnnualPage />
        </QueryClientProvider>
      </MemoryRouter>,
    )
    const february = (await screen.findByText('fevereiro')).closest('tr')!
    const balance = february.lastElementChild!
    expect(text(balance)).toBe('saída, ↓ R$ 150,00')
    expect(balance.firstElementChild).toHaveClass('text-expense')
    expect(text(screen.getByText('janeiro').closest('tr')!.lastElementChild)).toBe('R$ 0,00')
    expect(document.body.textContent).not.toMatch(/-\s?R\$/)
  })
})
