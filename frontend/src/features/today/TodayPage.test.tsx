import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthContext } from '@/features/auth/auth-context'
import { leftover, PICPAY, RENT, withoutBalance } from '@/features/dashboard/test-data'
import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Leftover } from '@/lib/types'

import { spokenText } from '@/test/spoken-text'

import { card, entry, invoice } from './test-data'
import { TodayPage } from './TodayPage'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      leftover: { get: vi.fn() },
      transactions: { ...original.api.transactions, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      invoices: { ...original.api.invoices, list: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
      goals: { ...original.api.goals, list: vi.fn() },
      recurring: { ...original.api.recurring, confirm: vi.fn() },
    },
  }
})

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ')

const STALE: Leftover = leftover({
  items: [RENT],
  balance: { amount_cents: 60_000, as_of: '2026-11-20', stale: true },
  salary: null,
})

function show() {
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AuthContext.Provider
          value={{
            user: { username: 'ana', is_admin: false, palette: 'cobre', theme_mode: 'auto' },
            logout: vi.fn(),
          }}
        >
          <TodayPage />
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { user, ...view }
}

const sentence = async () => plain((await screen.findByText(/^Vai (sobrar|faltar)/)).textContent)

describe('TodayPage', () => {
  beforeEach(() => {
    // O React Query avisa a tela por um setTimeout(0): o relógio falso anda junto com o de verdade.
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-11-30T14:25:00'))
    localStorage.clear()
    vi.mocked(api.leftover.get)
      .mockReset()
      .mockResolvedValue(leftover({ items: [RENT] }))
    vi.mocked(api.transactions.list).mockReset().mockResolvedValue([])
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
    vi.mocked(api.cards.invoice).mockReset().mockResolvedValue(invoice())
    vi.mocked(api.invoices.list).mockReset().mockResolvedValue({ imports: [], standby_count: 0, standby_cents: 0 })
    vi.mocked(api.categories.list).mockReset().mockResolvedValue([])
    vi.mocked(api.goals.list).mockReset().mockResolvedValue([])
  })
  afterEach(() => vi.useRealTimers())

  it('abre com a data, a saudação e a frase', async () => {
    show()
    expect(screen.getByText('Segunda-feira, 30 de novembro · 14:25')).not.toHaveAttribute('aria-live')
    expect(screen.getByRole('heading', { level: 1, name: 'Boa tarde, Ana' })).toBeInTheDocument()
    expect(await sentence()).toBe('Vai faltar ↓ R$ 150,00 até 24/12.')
    expect(screen.getByText(/^Vai faltar/).querySelector('.text-expense')).not.toBeNull()
  })

  it('com sobra, a frase diz Vai sobrar', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [RENT], end_cents: 42_000, first_negative: null }))
    show()
    expect(await sentence()).toBe('Vai sobrar ↑ R$ 420,00 até 24/12.')
  })

  it('sem saldo, a frase é um botão que abre a janela do saldo', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(withoutBalance({ items: [RENT] }))
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Informe o saldo para ver quanto vai sobrar.' }))
    expect(await screen.findByRole('dialog', { name: 'Informar saldo' })).toBeInTheDocument()
  })

  it('com erro no /leftover, a frase some e o card oferece Tentar de novo', async () => {
    vi.mocked(api.leftover.get).mockRejectedValue(new Error('fora do ar'))
    show()
    expect(await screen.findByRole('button', { name: 'Não deu para carregar. Tentar de novo' })).toBeInTheDocument()
    expect(screen.queryByText(/^Vai (sobrar|faltar)/)).toBeNull()
    expect(screen.queryByRole('button', { name: /^Informe o saldo/ })).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Boa tarde, Ana' })).toBeInTheDocument()
  })

  it('conta nova: saudação, pedido do saldo, aviso do salário e card sem listas', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      withoutBalance({ salary: null, items: [], pending_until_today: [], outflow_cents: 0 }),
    )
    show()
    expect(await screen.findByText('Cadastre seu salário como fixa')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Informe o saldo para ver quanto vai sobrar.' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Informar saldo' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Para resolver' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Lançados hoje' })).toBeNull()
    expect(screen.getAllByRole('region', { name: 'Aviso' })).toHaveLength(1)
  })

  it('os avisos só entram depois que a sobra, os cartões e as importações chegam', async () => {
    let answer: (value: Leftover) => void = () => {}
    vi.mocked(api.leftover.get).mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    vi.mocked(api.invoices.list).mockResolvedValue({ imports: [], standby_count: 2, standby_cents: 5_000 })
    show()
    await screen.findByText('Segunda-feira, 30 de novembro · 14:25')
    await act(async () => vi.advanceTimersByTimeAsync(50))
    expect(screen.queryByRole('region', { name: 'Aviso' })).toBeNull()
    act(() => answer(STALE))
    expect(await screen.findByText('Seu saldo é de 20/11')).toBeInTheDocument()
  })

  // O teste acima segura só a sobra. Aqui a sobra (com o saldo antigo) já chegou, e falta a outra resposta: o aviso
  // do saldo não pode entrar antes dela, senão o das datas ou o da importação entraria depois na frente dele.
  it.each([
    [
      'os cartões',
      (release: Promise<void>) =>
        vi.mocked(api.cards.list).mockImplementation(async () => {
          await release
          return []
        }),
    ],
    [
      'as importações',
      (release: Promise<void>) =>
        vi.mocked(api.invoices.list).mockImplementation(async () => {
          await release
          return { imports: [], standby_count: 0, standby_cents: 0 }
        }),
    ],
  ] as const)('os avisos esperam também %s', async (_, hold) => {
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    let release: () => void = () => {}
    hold(new Promise<void>((resolve) => (release = resolve)))
    show()
    expect(await sentence()).toBe('Vai faltar ↓ R$ 150,00 até 24/12.')
    expect(screen.queryByRole('region', { name: 'Aviso' })).toBeNull()
    await act(async () => release())
    expect(await screen.findByText('Seu saldo é de 20/11')).toBeInTheDocument()
  })

  it('a seta do saldo antigo abre a janela do saldo', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    const { user } = show()
    const notice = await screen.findByRole('region', { name: 'Aviso' })
    await user.click(within(notice).getByRole('button', { name: 'Atualizar saldo' }))
    expect(await screen.findByRole('dialog', { name: 'Atualizar saldo' })).toBeInTheDocument()
  })

  // O teste de contraste confere as --today-* por cima da capa; estas classes são o que faz a tela usá-las.
  it('cada parte da Hoje leva a classe que troca as cores pelas da capa', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    show()
    const notice = await screen.findByRole('region', { name: 'Aviso' })
    expect(screen.getByRole('heading', { level: 1 }).closest('section')).toHaveClass('today-column')
    expect(notice).toHaveClass('today-notice')
    expect(within(notice).getByRole('button', { name: 'Atualizar saldo' })).toHaveClass('today-notice-go')
    expect(screen.getByRole('button', { name: 'Novo lançamento' })).toHaveClass('today-chip')
    expect(await screen.findByRole('region', { name: 'Dinheiro' })).toHaveClass('today-card')
  })

  it('com o olho ligado, nenhum valor da Hoje aparece', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        items: [PICPAY],
        pending_until_today: [{ rule_id: 3, description: 'Internet', date: '2026-11-20', amount_cents: -9_990 }],
      }),
    )
    vi.mocked(api.transactions.list).mockResolvedValue([entry({ description: 'Padaria' })])
    setValuesHidden(true)
    try {
      const { container } = show()
      await screen.findByText('Padaria')
      await screen.findByText('Fatura do PicPay')
      await screen.findByText(/^Vai faltar/)
      expect(container.textContent).not.toMatch(/R\$\s?\d/)
      expect(spokenText(container)).toContain('valor oculto')
      expect(spokenText(container)).not.toMatch(/R\$\s?\d/)
    } finally {
      setValuesHidden(false)
    }
  })

  it('depois do X, o foco vai para a próxima seta e, no fim, para Novo lançamento', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    const { user } = show()
    await screen.findByText('Seu saldo é de 20/11')
    await user.click(screen.getByRole('button', { name: 'Esconder aviso até amanhã' }))
    expect(screen.getByRole('link', { name: 'Cadastrar salário' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Esconder aviso até amanhã' }))
    expect(screen.getByRole('button', { name: 'Novo lançamento' })).toHaveFocus()
    expect(document.activeElement).not.toBe(document.body)
  })

  it('a seta das datas abre o Conferir datas da fatura aberta', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([card({ name: 'Nubank', check_dates: true })])
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Conferir datas' }))
    const dialog = await screen.findByRole('dialog', { name: 'Conferir datas' })
    expect(within(dialog).getByLabelText('Melhor dia de compra (fechamento)')).toHaveValue('2026-10-05')
  })

  it('Novo lançamento abre a janela com a data de hoje', async () => {
    const { user } = show()
    await user.click(
      within(screen.getByRole('group', { name: 'Atalhos' })).getByRole('button', { name: 'Novo lançamento' }),
    )
    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(within(dialog).getByLabelText('Data')).toHaveValue('2026-11-30')
  })

  it('na virada do dia, a tela passa para o dia novo e busca de novo', async () => {
    vi.setSystemTime(new Date('2026-11-30T23:59:30'))
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Boa noite, Ana' })).toBeInTheDocument()
    await sentence()
    expect(api.leftover.get).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTimeAsync(30_000))
    expect(screen.getByText('Terça-feira, 1 de dezembro · 00:00')).toBeInTheDocument()
    await vi.waitFor(() => expect(api.leftover.get).toHaveBeenCalledTimes(2))
    expect(api.transactions.list).toHaveBeenLastCalledWith({ month: '2026-12' })
  })
})
