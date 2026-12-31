import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { MODELS, forecast } from '@/features/forecast/test-data'
import { category, limit } from '@/features/limits/test-data'
import type { YearSummary } from '@/lib/types'

import { PlanningPage } from './PlanningPage'

interface Call {
  name: string
  release: () => void
}

// Toda chamada à API fica presa até o teste soltar, qualquer que seja: uma consulta nova numa seção entra sozinha aqui.
const state = vi.hoisted(() => ({ calls: [] as Call[], responses: {} as Record<string, () => unknown> }))

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  const held =
    (name: string) =>
    (..._args: unknown[]) =>
      new Promise((resolve, reject) => {
        const respond = state.responses[name]
        // Sem resposta conhecida, a consulta falha: a seção mostra o erro, e a chegada já não deve esperar por ela.
        state.calls.push({ name, release: () => (respond ? resolve(respond()) : reject(new Error(name))) })
      })
  const api = new Proxy(original.api, {
    get: (target, group: string) =>
      new Proxy(Reflect.get(target, group), { get: (_group, fn: string) => held(`${group}.${fn}`) }),
  })
  return { ...original, api }
})

/** As consultas que não mudam a altura da página: a chegada não precisa esperar por elas. */
const WITHOUT_HEIGHT = new Set(['categories.list']) // só alimenta as categorias livres do "Novo teto"

const flow = (total: number) => ({ realized_cents: total, pending_cents: 0, total_cents: total })
const yearSummary = (): YearSummary => ({
  year: 2026,
  income: flow(500_000),
  needs: flow(300_000),
  wants: flow(100_000),
  savings: flow(0),
  balance_cents: 100_000,
  months: [],
  thermometer: { status: 'controlled', spending_pct: 80, limit_pct: 80 },
})

const scrolled = () => vi.mocked(Element.prototype.scrollIntoView)

function renderPlanning(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <PlanningPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** O React Query avisa as telas num setTimeout: espera as respostas soltas chegarem à página. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function releaseAll(except?: string) {
  // Soltar uma resposta pode pedir outras (uma seção que só consulta depois da primeira): solta até não sobrar nada.
  for (;;) {
    await settle()
    const pending = state.calls.filter((call) => call.name !== except)
    if (pending.length === 0) return
    state.calls = state.calls.filter((call) => call.name === except)
    pending.forEach((call) => call.release())
  }
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T12:00:00'))
  state.calls = []
  state.responses = {
    'categories.list': () => [category({ id: 1, name: 'Comida fora' })],
    'limits.list': () => [limit({ category_id: 1 })],
    'forecast.month': () => forecast(),
    'forecast.models': () => MODELS,
    'summary.year': () => yearSummary(),
  }
  Element.prototype.scrollIntoView = vi.fn()
  // Os títulos abaixo da tela: a chegada rola, e o teste vê quando.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: 2000,
    bottom: 2024,
    left: 0,
    right: 100,
    width: 100,
    height: 24,
    x: 0,
    y: 2000,
    toJSON: () => ({}),
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('PlanningPage, a chegada espera tudo o que muda a altura', () => {
  it('chegando com #anual, qualquer consulta que chegue por último segura a rolagem até ela chegar', async () => {
    renderPlanning('/planejamento#anual')
    await settle()
    const names = [...new Set(state.calls.map((call) => call.name))].filter((name) => !WITHOUT_HEIGHT.has(name))
    expect(names.length).toBeGreaterThan(0)
    cleanup()

    for (const last of names) {
      state.calls = []
      scrolled().mockClear()
      renderPlanning('/planejamento#anual')
      await releaseAll(last)
      expect(scrolled(), `a página rolou antes de ${last} chegar`).not.toHaveBeenCalled()
      await releaseAll()
      await waitFor(() => expect(scrolled()).toHaveBeenCalledTimes(1))
      expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toHaveFocus()
      cleanup()
    }
  })
})
