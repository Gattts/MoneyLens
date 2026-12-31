import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import { expectNoMaskSpoken } from '@/test/spoken-text'

import { ForecastSection } from './ForecastSection'
import { MODELS, forecast } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      forecast: { month: vi.fn(), models: vi.fn() },
    },
  }
})

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ForecastSection />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ForecastSection', () => {
  beforeEach(() => {
    vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
    vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS)
  })

  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      renderPage()
      await screen.findByText(/Comida fora/)
      await screen.findByText('Versão 2')
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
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
    const spoken = (start: RegExp) => screen.getByText(start).textContent?.replace(/\s/g, ' ')
    expect(spoken(/^Erro médio do modelo/)).toBe('Erro médio do modelo: R$ 12,34')
    expect(spoken(/^Da estatística/)).toBe('Da estatística: R$ 20,00')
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

describe('ForecastSection, mês de pagamento', () => {
  beforeEach(() => {
    vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
    vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS)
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

  it('o card "Este mês" diz que o investimento entra só pelas fixas e parcelas, e os aportes avulsos ficam de fora', async () => {
    renderPage()
    await screen.findByText(/Mercado/)
    expect(
      screen.getByText(/Investimento entra só pelas fixas e parcelas; aportes avulsos ficam de fora\.$/),
    ).toBeInTheDocument()
  })
})

describe('ForecastSection, fonte da previsão', () => {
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

describe('ForecastSection, frase do título', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-27T12:00:00'))
    vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
    vi.mocked(api.forecast.models).mockReset().mockResolvedValue(MODELS)
  })
  afterEach(() => vi.useRealTimers())

  it('com histórico suficiente: "Previsão de R$ 360,00 em gastos para outubro.", na cor de destaque', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toBeInTheDocument()
    const sentence = await screen.findByText(/^Previsão de/)
    expect(sentence).toHaveTextContent('Previsão de R$ 360,00 em gastos para outubro.')
    expect(sentence.querySelector('.text-primary')).not.toBeNull()
    expect(screen.queryByText(/como o modelo está aprendendo/)).not.toBeInTheDocument()
  })

  it('com investimento planejado, a frase diz "em gastos e investimentos": guardar não é gastar', async () => {
    const planned = forecast()
    vi.mocked(api.forecast.month).mockResolvedValue(forecast({ total: { ...planned.total, savings_cents: 8_000 } }))
    renderPage()
    expect(await screen.findByText(/^Previsão de/)).toHaveTextContent(
      'Previsão de R$ 360,00 em gastos e investimentos para outubro.',
    )
  })

  it('sem investimento planejado, fica "em gastos", mesmo com uma categoria chamada Investimentos na lista', async () => {
    const [comida, mercado] = forecast().categories
    const investimentos = { ...mercado, category_id: 3, name: 'Investimentos', icon: '📈' }
    vi.mocked(api.forecast.month).mockResolvedValue(forecast({ categories: [comida, mercado, investimentos] }))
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
