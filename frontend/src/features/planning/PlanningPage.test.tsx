import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import type { YearSummary } from '@/lib/types'
import { MODELS, forecast } from '@/features/forecast/test-data'
import { category, limit } from '@/features/limits/test-data'

import { PlanningPage } from './PlanningPage'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      categories: { ...original.api.categories, list: vi.fn() },
      limits: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), suggestion: vi.fn() },
      forecast: { month: vi.fn(), models: vi.fn() },
      summary: { ...original.api.summary, year: vi.fn() },
    },
  }
})

const flow = (total: number) => ({ realized_cents: total, pending_cents: 0, total_cents: total })

function yearSummary(): YearSummary {
  return {
    year: 2026,
    income: flow(500_000),
    needs: flow(300_000),
    wants: flow(100_000),
    savings: flow(0),
    balance_cents: 100_000,
    months: [
      {
        month: '2026-12',
        income: flow(500_000),
        needs: flow(300_000),
        wants: flow(100_000),
        savings: flow(0),
        balance_cents: 100_000,
      },
    ],
    thermometer: { status: 'controlled', spending_pct: 80, limit_pct: 80 },
  }
}

function renderPlanning(path = '/planejamento', client = new QueryClient()) {
  client.setDefaultOptions({ queries: { retry: false } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <PlanningPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}

beforeAll(() => {
  // O gráfico do Anual mede o espaço com ResizeObserver, que o jsdom não tem.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T12:00:00'))
  vi.mocked(api.categories.list)
    .mockReset()
    .mockResolvedValue([category({ id: 1, name: 'Comida fora' })])
  vi.mocked(api.limits.list)
    .mockReset()
    .mockResolvedValue([limit({ category_id: 1 })])
  vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
  vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS)
  vi.mocked(api.summary.year).mockReset().mockResolvedValue(yearSummary())
})
afterEach(() => vi.useRealTimers())

describe('PlanningPage', () => {
  it('mostra Planejamento e as seções Tetos, Previsão e Anual, nessa ordem', async () => {
    renderPlanning()
    expect(await screen.findByRole('heading', { level: 1, name: 'Planejamento' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toBeInTheDocument()
    const ids = screen
      .getAllByRole('region')
      .map((region) => region.id)
      .filter((id) => ['tetos', 'previsao', 'anual'].includes(id))
    expect(ids).toEqual(['tetos', 'previsao', 'anual'])
  })

  it('com ?mes=2026-10, o título dos Tetos diz Tetos · outubro', async () => {
    renderPlanning('/planejamento?mes=2026-10')
    const heading = await screen.findByRole('heading', { level: 2, name: 'Tetos' })
    expect(heading.parentElement).toHaveTextContent('Tetos · outubro')
  })
})
