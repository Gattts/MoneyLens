import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import type { Bucket, Category } from '@/lib/types'

import { ForecastPage } from './ForecastPage'
import { MODELS, forecast } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      forecast: { month: vi.fn(), models: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
    },
  }
})

const category = (id: number, default_bucket: Bucket | null): Category =>
  ({ id, name: `Categoria ${id}`, icon: '•', kind: 'expense', default_bucket, archived: false }) as Category

/** Comida fora (1) e Mercado (2), como no test-data, e Investimentos (3), do grupo Poupança. */
const CATEGORIES = [category(1, 'wants'), category(2, 'needs'), category(3, 'savings')]

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ForecastPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ForecastPage', () => {
  beforeEach(() => {
    vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
    vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS)
    vi.mocked(api.categories.list).mockReset().mockResolvedValue(CATEGORIES)
  })

  it('mostra cada categoria com gasto, provável, teto e estatística, e o selo de alerta', async () => {
    renderPage()
    const row = (await screen.findByText(/Comida fora/)).closest('tr')!
    expect(within(row).getByText('Acima do normal')).toBeInTheDocument()
    expect(within(row).getAllByText('R$ 250,00').length).toBeGreaterThan(0)
    expect(within(row).getByText('R$ 210,00')).toBeInTheDocument()
    const other = screen.getByText(/Mercado/).closest('tr')!
    expect(within(other).queryByText('Acima do normal')).not.toBeInTheDocument()
  })

  it('mostra o histórico de treinos com as métricas', async () => {
    renderPage()
    expect(await screen.findByText('Versão 2')).toBeInTheDocument()
    expect(screen.getByText('Em uso')).toBeInTheDocument()
    expect(screen.getByText('Erro médio do modelo: R$ 12,34')).toBeInTheDocument()
    expect(screen.getByText('Da estatística: R$ 20,00')).toBeInTheDocument()
    expect(screen.getByText('O máximo provável cobriu 88% dos casos')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Máximo provável' })).toBeInTheDocument()
  })

  it('sem modelo próprio, explica como treinar', async () => {
    vi.mocked(api.forecast.models).mockResolvedValue([])
    renderPage()
    expect(
      await screen.findByText('Usando o modelo base. Rode `financeiro treinar` com pelo menos 2 meses fechados.'),
    ).toBeInTheDocument()
  })
})

describe('ForecastPage, mês de pagamento', () => {
  beforeEach(() => {
    vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
    vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS)
    vi.mocked(api.categories.list).mockReset().mockResolvedValue(CATEGORIES)
  })

  it('mostra o comprometido (faturas, parcelas e fixas do mês) em vez do gasto até agora', async () => {
    renderPage()
    const row = (await screen.findByText(/Mercado/)).closest('tr')!
    expect(screen.getByRole('columnheader', { name: 'Comprometido' })).toBeInTheDocument()
    expect(
      within(row).getByText('R$ 80,00', { normalizer: (text) => text.replace(/\u00a0/g, ' ') }),
    ).toBeInTheDocument()
    expect(screen.getByText(/compras no cartão contam no mês em que a fatura vence/)).toBeInTheDocument()
  })
})

describe('ForecastPage, fonte da previsão', () => {
  beforeEach(() => vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS))

  it('diz quando o provável vem da estatística (ela errou menos que o modelo no teste)', async () => {
    vi.mocked(api.forecast.month)
      .mockReset()
      .mockResolvedValue(forecast({ source: 'statistic' }))
    renderPage()
    expect(
      await screen.findByText(/pela estatística, que errou menos que o seu modelo no último treino/),
    ).toBeInTheDocument()
  })

  it('com o modelo próprio, diz "pelo seu modelo"', async () => {
    vi.mocked(api.forecast.month)
      .mockReset()
      .mockResolvedValue(forecast({ source: 'model' }))
    renderPage()
    expect(await screen.findByText(/pelo seu modelo/)).toBeInTheDocument()
  })
})

describe('ForecastPage, frase do título', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-27T12:00:00'))
    vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
    vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS)
    vi.mocked(api.categories.list).mockReset().mockResolvedValue(CATEGORIES)
  })
  afterEach(() => vi.useRealTimers())

  it('com histórico suficiente: "Previsão de R$ 360,00 em gastos para outubro.", na cor de destaque', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Previsão' })).toBeInTheDocument()
    const sentence = await screen.findByText(/^Previsão de/)
    expect(sentence).toHaveTextContent('Previsão de R$ 360,00 em gastos para outubro.')
    expect(sentence.querySelector('.text-primary')).not.toBeNull()
    expect(screen.queryByText(/como o modelo está aprendendo/)).not.toBeInTheDocument()
  })

  it('com investimento na previsão, a frase diz "em gastos e investimentos": guardar não é gastar', async () => {
    const [comida, mercado] = forecast().categories
    const investimentos = { ...mercado, category_id: 3, name: 'Investimentos', icon: '📈' }
    vi.mocked(api.forecast.month).mockResolvedValue(forecast({ categories: [comida, mercado, investimentos] }))
    renderPage()
    expect(await screen.findByText(/^Previsão de/)).toHaveTextContent(
      'Previsão de R$ 360,00 em gastos e investimentos para outubro.',
    )
  })

  it('com a categoria da Poupança cadastrada mas fora da previsão, fica "em gastos"', async () => {
    renderPage()
    expect(await screen.findByText(/^Previsão de/)).toHaveTextContent('Previsão de R$ 360,00 em gastos para outubro.')
    await vi.waitFor(() => expect(api.categories.list).toHaveBeenCalled())
  })

  it('enquanto as categorias carregam, a frase espera: não mostra "em gastos" para trocar logo depois', async () => {
    const [comida, mercado] = forecast().categories
    const investimentos = { ...mercado, category_id: 3, name: 'Investimentos', icon: '📈' }
    vi.mocked(api.forecast.month).mockResolvedValue(forecast({ categories: [comida, mercado, investimentos] }))
    let release: (categories: Category[]) => void = () => {}
    vi.mocked(api.categories.list).mockReturnValue(
      new Promise((resolve) => {
        release = resolve
      }),
    )
    renderPage()
    expect(await screen.findByText(/Investimentos/)).toBeInTheDocument()
    expect(screen.queryByText(/^Previsão de/)).not.toBeInTheDocument()
    release(CATEGORIES)
    expect(await screen.findByText(/^Previsão de/)).toHaveTextContent(
      'Previsão de R$ 360,00 em gastos e investimentos para outubro.',
    )
  })

  it('sem a lista de categorias (erro ao buscar), a frase aparece e fica "em gastos"', async () => {
    const [comida, mercado] = forecast().categories
    const investimentos = { ...mercado, category_id: 3, name: 'Investimentos', icon: '📈' }
    vi.mocked(api.forecast.month).mockResolvedValue(forecast({ categories: [comida, mercado, investimentos] }))
    vi.mocked(api.categories.list).mockRejectedValue(new Error('falhou'))
    renderPage()
    expect(await screen.findByText(/^Previsão de/)).toHaveTextContent('Previsão de R$ 360,00 em gastos para outubro.')
  })

  it('com menos meses de histórico que o mínimo, o título fica simples, com a descrição', async () => {
    vi.mocked(api.forecast.month).mockResolvedValue(forecast({ history_months: 2 }))
    renderPage()
    expect(
      await screen.findByText(
        'Quanto você deve gastar até o fim do mês, por categoria, e como o modelo está aprendendo.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^Previsão de/)).not.toBeInTheDocument()
  })
})
