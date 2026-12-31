import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { MonthSummary, Transaction } from '@/lib/types'
import { expectNoMaskSpoken, spokenText } from '@/test/spoken-text'

import { TransactionsPage } from './TransactionsPage'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      transactions: { ...original.api.transactions, list: vi.fn() },
      summary: { ...original.api.summary, month: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn() },
      goals: { ...original.api.goals, list: vi.fn() },
    },
  }
})

function row(id: number, kind: Transaction['kind'], amount_cents: number, description: string): Transaction {
  return {
    id,
    description,
    kind,
    amount_cents,
    date: '2026-12-10',
    category_id: 1,
    bucket: kind === 'expense' ? 'needs' : null,
    payment_method: 'pix',
    card_id: null,
    goal_id: null,
    notes: '',
    installment_group: null,
    installment_number: null,
    installment_total: null,
    recurring_rule_id: null,
    recurrence_month: null,
    payment_month: '2026-12',
    payment_date: null,
    invoice_month: null,
  }
}

const MONTH = [
  row(1, 'expense', 5450, 'Padaria'),
  row(2, 'expense', 3200, 'Farmácia'),
  row(3, 'income', 720000, 'Salário'),
]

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T12:00:00'))
  vi.mocked(api.transactions.list)
    .mockReset()
    .mockImplementation(async (filters) => (filters.q ? MONTH.filter((item) => item.description === 'Padaria') : MONTH))
  vi.mocked(api.summary.month).mockReset().mockResolvedValue(summary(2))
  vi.mocked(api.categories.list).mockResolvedValue([])
  vi.mocked(api.cards.list).mockResolvedValue([])
  vi.mocked(api.goals.list).mockResolvedValue([])
})
afterEach(() => vi.useRealTimers())

function renderPage(path = '/lancamentos?mes=2026-12') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <TransactionsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function GoToJanuary() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => void navigate('/lancamentos?mes=2027-01')}>
      Ir para janeiro
    </button>
  )
}

describe('TransactionsPage, título em frase', () => {
  it('o Importar fatura leva às importações', async () => {
    renderPage()
    expect(await screen.findByRole('link', { name: 'Importar fatura' })).toHaveAttribute('href', '/faturas')
  })

  it('a frase soma as saídas do mês, e os chips mostram o que entrou, o que saiu e as fixas a confirmar', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Lançamentos' })).toBeInTheDocument()
    expect(await screen.findByText(/^Saíram/)).toHaveTextContent('Saíram ↓ R$ 86,50 em dezembro.')
    expect(screen.getByText('Entrou').closest('[data-slot="chip"]')).toHaveTextContent('Entrou ↑ R$ 7.200,00')
    expect(screen.getByText('Saiu').closest('[data-slot="chip"]')).toHaveTextContent('Saiu ↓ R$ 86,50')
    expect(await screen.findByText(/^Fixas a confirmar/)).toHaveTextContent('Fixas a confirmar 2')
    expect(screen.queryByText('Investido')).not.toBeInTheDocument()
  })

  it('a busca filtra a lista, mas não muda a frase', async () => {
    renderPage()
    await screen.findByText(/^Saíram/)
    await userEvent.type(screen.getByRole('textbox', { name: 'Buscar pela descrição' }), 'Pada')
    await vi.waitFor(() => expect(api.transactions.list).toHaveBeenCalledWith(expect.objectContaining({ q: 'Pada' })))
    await vi.waitFor(() => expect(screen.queryByText('Farmácia')).not.toBeInTheDocument())
    expect(screen.getByText(/^Saíram/)).toHaveTextContent('Saíram ↓ R$ 86,50 em dezembro.')
  })

  it('com a busca, os dias sem nada somem, e o total do dia conta só o que ficou', async () => {
    const days = [
      { ...row(1, 'expense', 5450, 'Padaria'), date: '2026-12-14' },
      { ...row(2, 'expense', 3200, 'Farmácia'), date: '2026-12-14' },
      { ...row(3, 'income', 720000, 'Salário'), date: '2026-12-05' },
    ]
    vi.mocked(api.transactions.list).mockImplementation(async (filters) =>
      filters.q ? days.filter((item) => item.description === 'Padaria') : days,
    )
    renderPage()
    const day14 = await screen.findByRole('region', { name: 'Segunda-feira, 14 de dezembro' })
    expect(day14).toHaveTextContent('saiu R$ 86,50')
    expect(screen.getByRole('region', { name: 'Sábado, 5 de dezembro' })).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Buscar pela descrição' }), 'Pada')
    await vi.waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Sábado, 5 de dezembro' })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('region', { name: 'Segunda-feira, 14 de dezembro' })).toHaveTextContent('saiu R$ 54,50')
  })

  it('sem fixas a confirmar, o chip não aparece', async () => {
    vi.mocked(api.summary.month).mockResolvedValue(summary(0))
    renderPage()
    await screen.findByText(/^Saíram/)
    await vi.waitFor(() => expect(api.summary.month).toHaveBeenCalled())
    expect(screen.queryByText(/^Fixas a confirmar/)).not.toBeInTheDocument()
  })

  it('ao trocar de mês, o chip das fixas espera o resumo do mês novo: não mostra a contagem do anterior', async () => {
    vi.mocked(api.summary.month).mockImplementation((month) =>
      month === '2027-01' ? new Promise(() => {}) : Promise.resolve(summary(3)),
    )
    vi.mocked(api.transactions.list).mockImplementation(async (filters) =>
      filters.month === '2027-01' ? [row(3, 'income', 720000, 'Salário')] : MONTH,
    )
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/lancamentos?mes=2026-12']}>
          <GoToJanuary />
          <TransactionsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText(/^Fixas a confirmar/)).toHaveTextContent('Fixas a confirmar 3')
    await userEvent.click(screen.getByRole('button', { name: 'Ir para janeiro' }))
    expect(await screen.findByText('Nenhuma saída lançada para janeiro de 2027.')).toBeInTheDocument()
    expect(screen.queryByText(/^Fixas a confirmar/)).not.toBeInTheDocument()
  })

  it('se a lista do mês falha, o título fica simples, sem o esqueleto da frase pulsando ao lado do erro', async () => {
    vi.mocked(api.transactions.list).mockRejectedValue(new Error('Sem conexão com o servidor.'))
    renderPage()
    expect(await screen.findByText('Sem conexão com o servidor.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Lançamentos' })).toBeInTheDocument()
    expect(document.querySelector('header .animate-pulse')).toBeNull()
    expect(document.querySelector('[data-slot="chip"]')).toBeNull()
  })

  it('o que foi para a Poupança fica fora do "Saíram" e do "Saiu" e vai no chip "Investido", na cor do grupo', async () => {
    const reserve = { ...row(4, 'expense', 50000, 'Reserva'), bucket: 'savings' as const }
    vi.mocked(api.transactions.list).mockResolvedValue([...MONTH, reserve])
    renderPage()
    expect(await screen.findByText(/^Saíram/)).toHaveTextContent('Saíram ↓ R$ 86,50 em dezembro.')
    expect(screen.getByText('Saiu').closest('[data-slot="chip"]')).toHaveTextContent('Saiu ↓ R$ 86,50')
    const invested = screen.getByText('Investido').closest('[data-slot="chip"]')!
    expect(invested).toHaveTextContent('Investido R$ 500,00')
    expect(invested.querySelector('.text-savings')).not.toBeNull()
    expect(invested.textContent).not.toMatch(/[↑↓]/)
  })

  it('num mês futuro, a frase diz as saídas lançadas para ele, e os chips usam substantivos', async () => {
    const parcel = { ...row(5, 'expense', 30000, 'Parcela da TV'), date: '2027-03-10', payment_month: '2027-03' }
    const reserve = { ...row(6, 'expense', 20000, 'Reserva'), date: '2027-03-05', payment_month: '2027-03' }
    vi.mocked(api.transactions.list).mockResolvedValue([parcel, { ...reserve, bucket: 'savings' as const }])
    renderPage('/lancamentos?mes=2027-03')
    const sentence = await screen.findByText(/^Saídas lançadas para/)
    expect(sentence).toHaveTextContent('Saídas lançadas para março de 2027: ↓ R$ 300,00.')
    // O leitor de tela não ouve a seta: é a frase que diz que são saídas.
    expect(spokenText(sentence)).toBe('Saídas lançadas para março de 2027: R$ 300,00.')
    expect(screen.queryByText(/Devem sair/)).not.toBeInTheDocument()
    expect(screen.getByText('Entradas').closest('[data-slot="chip"]')).toHaveTextContent('Entradas R$ 0,00')
    expect(screen.getByText('Saídas').closest('[data-slot="chip"]')).toHaveTextContent('Saídas ↓ R$ 300,00')
    expect(screen.getByText('Investimentos').closest('[data-slot="chip"]')).toHaveTextContent('Investimentos R$ 200,00')
    expect(screen.queryByText(/^Saíram/)).not.toBeInTheDocument()
    expect(screen.queryByText('Entrou')).not.toBeInTheDocument()
  })

  it('num mês que já passou, continua "Saíram" e os chips Entrou e Saiu', async () => {
    renderPage('/lancamentos?mes=2026-11')
    expect(await screen.findByText(/^Saíram/)).toHaveTextContent('Saíram ↓ R$ 86,50 em novembro.')
    expect(screen.getByText('Entrou')).toBeInTheDocument()
    expect(screen.getByText('Saiu')).toBeInTheDocument()
  })

  it('mês sem saídas diz "Nenhuma saída em dezembro."', async () => {
    vi.mocked(api.transactions.list).mockResolvedValue([row(3, 'income', 720000, 'Salário')])
    renderPage()
    expect(await screen.findByText('Nenhuma saída em dezembro.')).toBeInTheDocument()
  })
})

describe('olho fechado', () => {
  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      renderPage()
      await screen.findByText(/^Saíram/)
      await screen.findByText('Farmácia')
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
  })

  it('com o olho fechado, a janela de excluir não lê o valor como bolinhas', async () => {
    setValuesHidden(true)
    try {
      const user = userEvent.setup()
      renderPage()
      await user.click(await screen.findByRole('button', { name: 'Excluir Farmácia' }))
      expectNoMaskSpoken(await screen.findByRole('alertdialog'))
    } finally {
      setValuesHidden(false)
    }
  })
})

// O "Hoje" é o dia do aparelho, no fuso dele: às 21h em São Paulo, o UTC já está no dia seguinte.
describe('TransactionsPage, o Hoje e o Ontem no fuso de São Paulo', () => {
  // O Node relê o TZ a cada troca: o teste vale igual com a suíte em UTC. O tsconfig do app não tem os tipos do Node.
  const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
  const timezone = env.TZ
  beforeEach(() => {
    env.TZ = 'America/Sao_Paulo'
    vi.mocked(api.transactions.list).mockResolvedValue([
      { ...row(1, 'expense', 4500, 'Jantar'), date: '2026-12-31' },
      { ...row(2, 'expense', 1200, 'Café'), date: '2026-12-30' },
    ])
  })
  afterEach(() => {
    if (timezone === undefined) delete env.TZ
    else env.TZ = timezone
  })

  it('às 23h de 31/12 (2h de 1º/1 no UTC), o jantar do dia 31 está em Hoje e o café do dia 30 em Ontem', async () => {
    vi.setSystemTime(new Date('2026-12-31T23:00:00-03:00'))
    renderPage('/lancamentos?mes=2026-12')
    expect(await screen.findByRole('region', { name: 'Hoje' })).toHaveTextContent('Jantar')
    expect(screen.getByRole('region', { name: 'Ontem' })).toHaveTextContent('Café')
  })

  it('à 0h30 de 1º de janeiro, olhando dezembro, o dia 31 é Ontem e o dia 30 leva o nome do dia', async () => {
    vi.setSystemTime(new Date('2027-01-01T00:30:00-03:00'))
    renderPage('/lancamentos?mes=2026-12')
    expect(await screen.findByRole('region', { name: 'Ontem' })).toHaveTextContent('Jantar')
    expect(screen.getByRole('region', { name: 'Quarta-feira, 30 de dezembro' })).toHaveTextContent('Café')
    expect(screen.queryByRole('region', { name: 'Hoje' })).not.toBeInTheDocument()
  })
})
