import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import type { Forecast, ForecastModelInfo, SpendingLimit, YearSummary } from '@/lib/types'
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

/** Uma resposta presa: só chega quando o teste solta. */
function held<T>() {
  let release!: (value: T) => void
  let fail!: (error: unknown) => void
  const promise = new Promise<T>((resolve, reject) => {
    release = resolve
    fail = reject
  })
  return { promise, release, fail }
}

const scrolled = () => vi.mocked(Element.prototype.scrollIntoView)

/** O jsdom não mede nada: põe os títulos das seções abaixo da tela (ou à vista), como na chegada de verdade. */
function headingsAt(top: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top,
    bottom: top + 24,
    left: 0,
    right: 100,
    width: 100,
    height: 24,
    x: 0,
    y: top,
    toJSON: () => ({}),
  })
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
  Element.prototype.scrollIntoView = vi.fn()
  headingsAt(2000)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.documentElement.style.removeProperty('scroll-padding-top')
  document.documentElement.style.removeProperty('scroll-padding-bottom')
})

describe('PlanningPage', () => {
  it('mostra Planejamento e as seções Tetos, Previsão e Anual, nessa ordem', async () => {
    renderPlanning()
    expect(await screen.findByRole('heading', { level: 1, name: 'Planejamento' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toBeInTheDocument()
    const ids = screen
      .getAllByRole('region')
      .map((region) => region.getAttribute('aria-labelledby'))
      .filter((id) => ['tetos', 'previsao', 'anual'].includes(id ?? ''))
    expect(ids).toEqual(['tetos', 'previsao', 'anual'])
  })

  it('com ?mes=2026-10, o título dos Tetos diz Tetos · outubro', async () => {
    renderPlanning('/planejamento?mes=2026-10')
    const heading = await screen.findByRole('heading', { level: 2, name: 'Tetos' })
    expect(heading.parentElement).toHaveTextContent('Tetos · outubro')
  })

  it('chegando com #previsao, só quando as três seções terminam de carregar, o título Previsão recebe o foco e a seção vem para a tela', async () => {
    const limits = held<SpendingLimit[]>()
    const month = held<Forecast>()
    const year = held<YearSummary>()
    vi.mocked(api.limits.list).mockReturnValue(limits.promise)
    vi.mocked(api.forecast.month).mockReturnValue(month.promise)
    vi.mocked(api.summary.year).mockReturnValue(year.promise)
    renderPlanning('/planejamento#previsao')
    expect(await screen.findByRole('heading', { level: 1, name: 'Planejamento' })).toBeInTheDocument()
    expect(scrolled()).not.toHaveBeenCalled()
    await act(async () => {
      limits.release([limit({ category_id: 1 })])
      month.release(forecast())
      year.release(yearSummary())
    })
    await waitFor(() => expect(scrolled()).toHaveBeenCalled())
    expect(scrolled()).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('previsao')!.closest('section'))
    expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toHaveFocus()
  })

  it('chegando com #anual, os Tetos carregarem por último não fazem a página rolar antes', async () => {
    const limits = held<SpendingLimit[]>()
    vi.mocked(api.limits.list).mockReturnValue(limits.promise)
    renderPlanning('/planejamento#anual')
    await waitFor(() => expect(api.summary.year).toHaveBeenCalled())
    expect(await screen.findByText(/Em 2026/)).toBeInTheDocument()
    expect(scrolled()).not.toHaveBeenCalled()
    await act(async () => limits.release([limit({ category_id: 1 })]))
    await waitFor(() => expect(scrolled()).toHaveBeenCalledTimes(1))
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('anual')!.closest('section'))
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toHaveFocus()
  })

  it('chegando com #anual, os Treinos do modelo por último (acima do Anual) não fazem a página rolar antes', async () => {
    const models = held<ForecastModelInfo[]>()
    vi.mocked(api.forecast.models).mockReturnValue(models.promise)
    renderPlanning('/planejamento#anual')
    expect(await screen.findByText(/Em 2026/)).toBeInTheDocument()
    expect(await screen.findByText('Este mês')).toBeInTheDocument()
    await waitFor(() => expect(api.limits.list).toHaveBeenCalled())
    await act(async () => {})
    expect(scrolled()).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).not.toHaveFocus()
    await act(async () => models.release(MODELS))
    await waitFor(() => expect(scrolled()).toHaveBeenCalledTimes(1))
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('anual')!.closest('section'))
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toHaveFocus()
  })

  it('trocar o ano no Anual mantém o ?mes= dos Tetos', async () => {
    renderPlanning('/planejamento?mes=2026-10')
    const heading = await screen.findByRole('heading', { level: 2, name: 'Tetos' })
    expect(heading.parentElement).toHaveTextContent('Tetos · outubro')
    fireEvent.click(await screen.findByRole('button', { name: 'Próximo ano' }))
    await waitFor(() => expect(api.summary.year).toHaveBeenCalledWith(2027))
    expect(screen.getByRole('heading', { level: 2, name: 'Tetos' }).parentElement).toHaveTextContent('Tetos · outubro')
    expect(api.limits.list).not.toHaveBeenCalledWith('2026-12')
  })

  it('com a previsão em erro, a chegada acontece do mesmo jeito', async () => {
    vi.mocked(api.forecast.month).mockRejectedValue(new Error('Falhou.'))
    renderPlanning('/planejamento#previsao')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toHaveFocus())
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('previsao')!.closest('section'))
  })

  it('sem tetos cadastrados, chegando com #tetos, o título Tetos recebe o foco', async () => {
    vi.mocked(api.limits.list).mockResolvedValue([])
    renderPlanning('/planejamento#tetos')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toHaveFocus())
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('tetos')!.closest('section'))
  })

  it('sem #, nada recebe o foco e a página não rola', async () => {
    renderPlanning()
    expect(await screen.findByText(/Em 2026/)).toBeInTheDocument()
    await waitFor(() => expect(api.limits.list).toHaveBeenCalled())
    expect(await screen.findByText('Comida fora')).toBeInTheDocument()
    expect(scrolled()).not.toHaveBeenCalled()
    expect(document.body).toHaveFocus()
  })

  it('a chegada acontece uma vez: quando os dados carregam de novo, o foco não volta', async () => {
    const client = renderPlanning('/planejamento#tetos')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toHaveFocus())
    const button = screen.getAllByRole('button', { name: /Novo teto/ })[0]
    button.focus()
    await act(() => client.invalidateQueries())
    await waitFor(() => expect(api.limits.list).toHaveBeenCalledTimes(2))
    expect(button).toHaveFocus()
    expect(scrolled()).toHaveBeenCalledTimes(1)
  })

  // Hoje a pílula tira o # (o setSearchParams navega para "?…"); se um dia ela o guardar, cada troca de mês terá uma
  // chave nova com o mesmo #. A chegada é uma por #: o foco fica em quem trocou o mês, e a página não rola de novo.
  it('um ?mes= que muda com o mesmo # no endereço não puxa o foco de novo nem rola outra vez', async () => {
    function MonthKeepingHash() {
      const navigate = useNavigate()
      return (
        <button type="button" onClick={() => navigate({ search: '?mes=2027-01', hash: '#tetos' })}>
          Mês com o #
        </button>
      )
    }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/planejamento#tetos']}>
          <MonthKeepingHash />
          <PlanningPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toHaveFocus())
    const button = screen.getByRole('button', { name: 'Mês com o #' })
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(api.limits.list).toHaveBeenCalledWith('2027-01'))
    // O React Query avisa as telas num setTimeout: espera a resposta do mês novo chegar à página.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(button).toHaveFocus()
    expect(scrolled()).toHaveBeenCalledTimes(1)
  })

  // Vindo do Resumo rolado até o "Ver previsão", a tela pode cair no meio da seção Previsão, mais alta que ela: o
  // `nearest` acha a seção à vista e não rola, e o título fica acima da tela. O que vale é o título estar à vista.
  it('com o título já à vista entre as barras, o foco vai a ele e a página não rola', async () => {
    headingsAt(120)
    renderPlanning('/planejamento#tetos')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toHaveFocus())
    expect(scrolled()).not.toHaveBeenCalled()
  })

  it('com o título acima da tela (a tela no meio da seção), a seção vai para o alto da tela', async () => {
    headingsAt(-300)
    renderPlanning('/planejamento#previsao')
    await waitFor(() => expect(scrolled()).toHaveBeenCalledExactlyOnceWith({ block: 'start' }))
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('previsao')!.closest('section'))
  })

  // O favorito antigo /previsao abre a página no alto: no computador (e no celular sem tetos), o título da Previsão fica
  // à vista, mas no pé da tela, com a seção inteira abaixo da dobra. Só não rola o título na metade de cima da tela.
  it('com o título à vista, mas na metade de baixo da tela, a seção vai para o alto da tela', async () => {
    headingsAt(window.innerHeight - 180)
    renderPlanning('/planejamento#previsao')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toHaveFocus())
    expect(scrolled()).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('previsao')!.closest('section'))
  })

  it('chegando com #anual, a Previsão do mês por último (acima do Anual) não faz a página rolar antes', async () => {
    const month = held<Forecast>()
    vi.mocked(api.forecast.month).mockReturnValue(month.promise)
    renderPlanning('/planejamento#anual')
    expect(await screen.findByText(/Em 2026/)).toBeInTheDocument()
    expect(await screen.findByText('Comida fora')).toBeInTheDocument()
    await waitFor(() => expect(api.forecast.models).toHaveBeenCalled())
    await act(async () => {})
    expect(scrolled()).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).not.toHaveFocus()
    await act(async () => month.release(forecast()))
    await waitFor(() => expect(scrolled()).toHaveBeenCalledTimes(1))
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('anual')!.closest('section'))
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toHaveFocus()
  })

  it('chegando com #anual, o próprio Anual por último não faz a página rolar antes de ele chegar', async () => {
    const year = held<YearSummary>()
    vi.mocked(api.summary.year).mockReturnValue(year.promise)
    renderPlanning('/planejamento#anual')
    expect(await screen.findByText('Comida fora')).toBeInTheDocument()
    expect(await screen.findByText('Este mês')).toBeInTheDocument()
    await act(async () => {})
    expect(scrolled()).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).not.toHaveFocus()
    await act(async () => year.release(yearSummary()))
    await waitFor(() => expect(scrolled()).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('heading', { level: 2, name: 'Anual' })).toHaveFocus()
  })

  // A barra do topo e a de baixo ficam por cima da página: o scroll-padding do html diz quanto cada uma cobre.
  it('com o título atrás da barra do topo, a seção vai para o alto da tela', async () => {
    document.documentElement.style.setProperty('scroll-padding-top', '64px')
    headingsAt(20)
    renderPlanning('/planejamento#tetos')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toHaveFocus())
    expect(scrolled()).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('tetos')!.closest('section'))
  })

  it('com o título atrás da barra de baixo, a seção vai para o alto da tela', async () => {
    document.documentElement.style.setProperty('scroll-padding-bottom', '96px')
    headingsAt(window.innerHeight - 60)
    renderPlanning('/planejamento#previsao')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toHaveFocus())
    expect(scrolled()).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    expect(scrolled().mock.contexts[0]).toBe(document.getElementById('previsao')!.closest('section'))
  })

  it('com as barras e o título entre elas, a página não rola', async () => {
    document.documentElement.style.setProperty('scroll-padding-top', '64px')
    document.documentElement.style.setProperty('scroll-padding-bottom', '96px')
    headingsAt(64)
    renderPlanning('/planejamento#tetos')
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Tetos' })).toHaveFocus())
    expect(scrolled()).not.toHaveBeenCalled()
  })
})
