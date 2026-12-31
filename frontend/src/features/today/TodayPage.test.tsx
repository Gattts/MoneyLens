import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ShellContext } from '@/components/layout/shell-context'
import { AuthContext } from '@/features/auth/auth-context'
import { leftover, monthSummary, occurrence, PICPAY, RENT, withoutBalance } from '@/features/dashboard/test-data'
import { api, ApiError } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Category, Leftover, TransactionDraft } from '@/lib/types'

import { rememberNotice } from '@/features/quick-entry/speech'
import { installFakeSpeech } from '@/test/fake-speech'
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
      transactions: { ...original.api.transactions, list: vi.fn(), parse: vi.fn(), create: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      invoices: { ...original.api.invoices, list: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
      goals: { ...original.api.goals, list: vi.fn() },
      recurring: { ...original.api.recurring, confirm: vi.fn() },
      summary: { ...original.api.summary, month: vi.fn() },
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

/** A Hoje dentro do layout de mentira, que diz se a gaveta da lente está aberta. */
function showInShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const page = (lensDrawerOpen: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AuthContext.Provider
          value={{ user: { username: 'ana', is_admin: false, palette: 'cobre', theme_mode: 'auto' }, logout: vi.fn() }}
        >
          <Routes>
            <Route element={<Outlet context={{ lensDrawerOpen } satisfies ShellContext} />}>
              <Route path="/" element={<TodayPage />} />
            </Route>
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  )
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
  const view = render(page(false))
  return { user, setDrawer: (open: boolean) => view.rerender(page(open)) }
}

const sentence = async () => plain((await screen.findByText(/^Vai (sobrar|faltar)/)).textContent)

const MEAL = {
  id: 10,
  name: 'Comida fora',
  icon: '🍽️',
  description: '',
  kind: 'expense',
  default_bucket: 'wants',
  archived: false,
} as Category
const LUNCH: TransactionDraft = {
  description: 'Almoço',
  kind: 'expense',
  amount_cents: 3200,
  installments: 1,
  date: '2026-11-30',
  payment_method: 'pix',
  card_id: null,
  category_id: 10,
}

/** Uma tela de toque: só a pergunta do ponteiro muda. */
function touchScreen() {
  const real = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) =>
    query === '(pointer: coarse)' ? ({ ...real(query), matches: true } as MediaQueryList) : real(query),
  )
}

/** Escreve a frase do almoço no campo, dá Enter e espera o "Entendi assim". */
async function readLunch(user: ReturnType<typeof userEvent.setup>) {
  vi.mocked(api.categories.list).mockResolvedValue([MEAL])
  vi.mocked(api.transactions.parse).mockResolvedValue(LUNCH)
  const field = screen.getByRole('textbox', { name: 'Lançar com uma frase' })
  await user.type(field, 'gastei 32 no almoço{Enter}')
  const region = await screen.findByRole('region', { name: 'Entendi assim' })
  return { field, region }
}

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
    vi.mocked(api.transactions.parse).mockReset()
    vi.mocked(api.transactions.create).mockReset().mockResolvedValue([entry()])
    vi.mocked(api.summary.month)
      .mockReset()
      .mockImplementation(async (month: string) => monthSummary({ month }))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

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
    [
      'o resumo do mês',
      (release: Promise<void>) =>
        vi.mocked(api.summary.month).mockImplementation(async (month: string) => {
          await release
          return monthSummary({ month })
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

  it('os avisos esperam também o resumo do mês anterior, que traz as fixas no cartão de lá', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    vi.mocked(api.summary.month).mockImplementation(async (month: string) => {
      if (month === '2026-10') await held
      return monthSummary({ month })
    })
    show()
    expect(await sentence()).toBe('Vai faltar ↓ R$ 150,00 até 24/12.')
    await act(async () => vi.advanceTimersByTimeAsync(50))
    expect(screen.queryByRole('region', { name: 'Aviso' })).toBeNull()
    await act(async () => release())
    expect(await screen.findByText('Seu saldo é de 20/11')).toBeInTheDocument()
  })

  it('com 2 pendências, o aviso do topo diz Você tem 2 pendências e a seta leva às Pendências do Resumo', async () => {
    // Uma fixa atrasada do "Vai sobrar" e uma fixa no cartão a confirmar, que vem do resumo do mês.
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        items: [RENT],
        pending_until_today: [{ rule_id: 3, description: 'Internet', date: '2026-11-20', amount_cents: -9_990 }],
      }),
    )
    vi.mocked(api.summary.month).mockImplementation(async (month: string) =>
      monthSummary({
        month,
        pending:
          month === '2026-11' ? [occurrence({ payment_method: 'credit_card', card_id: 1, date: '2026-11-28' })] : [],
      }),
    )
    show()
    const notice = await screen.findByRole('region', { name: 'Aviso' })
    expect(within(notice).getByText('Você tem 2 pendências')).toBeInTheDocument()
    expect(within(notice).getByText('Confirme as fixas e marque as faturas pagas em Finanças.')).toBeInTheDocument()
    expect(within(notice).getByRole('link', { name: 'Ver pendências' })).toHaveAttribute('href', '/financas#pendencias')
  })

  it('se o resumo do mês falha, o aviso conta só as linhas do Vai sobrar, e os outros avisos continuam', async () => {
    vi.mocked(api.summary.month).mockRejectedValue(new Error('falhou'))
    vi.mocked(api.leftover.get).mockResolvedValue({
      ...STALE,
      pending_until_today: [{ rule_id: 3, description: 'Internet', date: '2026-11-20', amount_cents: -9_990 }],
    })
    const { user } = show()
    expect(await screen.findByText('Você tem 1 pendência')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Esconder aviso até amanhã' }))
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
      await screen.findByText('Você tem 2 pendências')
      await screen.findByText(/^Vai faltar/)
      expect(container.textContent).not.toMatch(/R\$\s?\d/)
      expect(spokenText(container)).toContain('valor oculto')
      expect(spokenText(container)).not.toMatch(/R\$\s?\d/)
    } finally {
      setValuesHidden(false)
    }
  })

  it('depois do X, o foco vai para a próxima seta e, no fim, para o campo de frase', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    const { user } = show()
    await screen.findByText('Seu saldo é de 20/11')
    await user.click(screen.getByRole('button', { name: 'Esconder aviso até amanhã' }))
    expect(screen.getByRole('link', { name: 'Cadastrar salário' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Esconder aviso até amanhã' }))
    expect(screen.getByRole('textbox', { name: 'Lançar com uma frase' })).toHaveFocus()
    expect(document.activeElement).not.toBe(document.body)
  })

  it('na tela de toque, o fim dos avisos põe o foco em Novo lançamento, e não no campo', async () => {
    touchScreen()
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    const { user } = show()
    await screen.findByText('Seu saldo é de 20/11')
    await user.click(screen.getByRole('button', { name: 'Esconder aviso até amanhã' }))
    await user.click(screen.getByRole('button', { name: 'Esconder aviso até amanhã' }))
    expect(screen.getByRole('button', { name: 'Novo lançamento' })).toHaveFocus()
  })

  it.each([
    [2, true],
    [3, false],
  ])('com %i leituras da conta já contadas, o card traz a dica: %s', async (counted, shown) => {
    localStorage.setItem('moneylens:entendi-dica', JSON.stringify({ ana: counted, bia: 0 }))
    const { user } = show()
    const { region } = await readLunch(user)
    await within(region).findByRole('button', { name: /^Valor/ })
    expect(within(region).queryByText('Clique num pedaço para corrigir.') !== null).toBe(shown)
  })

  it('com a gaveta da lente aberta, o campo e o card da Hoje somem e voltam como estavam', async () => {
    const { user, setDrawer } = showInShell()
    const { region } = await readLunch(user)
    await user.click(await within(region).findByRole('button', { name: /^Dia: Hoje/ }))
    await user.click(screen.getByRole('button', { name: 'Ontem' }))
    setDrawer(true)
    expect(screen.queryByRole('textbox', { name: 'Lançar com uma frase' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
    // Escondidos, e não desmontados: o resto da página fica.
    expect(screen.getByRole('textbox', { name: 'Lançar com uma frase', hidden: true })).not.toBeVisible()
    expect(screen.getByRole('group', { name: 'Atalhos' })).toBeVisible()
    setDrawer(false)
    expect(screen.getByRole('textbox', { name: 'Lançar com uma frase' })).toHaveValue('gastei 32 no almoço')
    const back = screen.getByRole('region', { name: 'Entendi assim' })
    expect(within(back).getByRole('button', { name: /^Dia: Ontem/ })).toBeVisible()
  })

  it('o campo de frase fica entre o aviso e os atalhos', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(STALE)
    show()
    const notice = await screen.findByRole('region', { name: 'Aviso' })
    const field = screen.getByRole('textbox', { name: 'Lançar com uma frase' })
    const shortcuts = screen.getByRole('group', { name: 'Atalhos' })
    expect(notice.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(field.compareDocumentPosition(shortcuts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a frase mostra o Entendi assim, e salvar limpa o campo e devolve o foco a ele', async () => {
    const { user } = show()
    const { field, region } = await readLunch(user)
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: 'gastei 32 no almoço', today: '2026-11-30' })
    expect(field.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(region).toHaveClass('today-card')
    await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument())
    expect(api.transactions.create).toHaveBeenCalledTimes(1)
    expect(field).toHaveValue('')
    expect(field).toHaveFocus()
  })

  it('na tela de toque, depois de salvar, o foco vai para Novo lançamento e nunca para um campo', async () => {
    touchScreen()
    const { user } = show()
    const { region } = await readLunch(user)
    await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Novo lançamento' })).toHaveFocus())
    expect(document.activeElement?.tagName).not.toBe('INPUT')
  })

  it('o X do card fecha sem gravar, deixa a frase e devolve o foco ao campo', async () => {
    const { user } = show()
    const { field, region } = await readLunch(user)
    await user.click(within(region).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
    expect(field).toHaveValue('gastei 32 no almoço')
    expect(field).toHaveFocus()
    expect(api.transactions.create).not.toHaveBeenCalled()
  })

  it('o Esc no campo, logo depois do Enter, fecha o card sem gravar e deixa a frase', async () => {
    const { user } = show()
    const { field } = await readLunch(user)
    expect(field).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
    expect(field).toHaveValue('gastei 32 no almoço')
    expect(field).toHaveFocus()
    expect(api.transactions.create).not.toHaveBeenCalled()
  })

  describe('o Esc com o foco fora do campo e do card', () => {
    const shownCard = () => screen.queryByRole('region', { name: 'Entendi assim' })
    const newEntryButton = () => screen.getByRole('button', { name: 'Novo lançamento' })

    it('com o foco fora do campo e do card, o Esc fecha o card e deixa a frase', async () => {
      const { user } = show()
      const { field } = await readLunch(user)
      newEntryButton().focus()
      await user.keyboard('{Escape}')
      expect(shownCard()).not.toBeInTheDocument()
      expect(field).toHaveValue('gastei 32 no almoço')
      // O foco fica onde a pessoa estava.
      expect(newEntryButton()).toHaveFocus()
    })

    it('com uma janela aberta por cima, o Esc fecha só a janela, e o card fica', async () => {
      const { user } = show()
      await readLunch(user)
      await user.click(newEntryButton())
      const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
      await user.keyboard('{Escape}')
      await waitFor(() => expect(dialog).not.toBeInTheDocument())
      expect(shownCard()).toBeInTheDocument()
    })

    it('com a gaveta da lente aberta por cima, o Esc é dela: o card da Hoje fica', async () => {
      const { user } = show()
      await readLunch(user)
      // A gaveta se marca assim na página (Dock); o Esc dela é tratado lá.
      const drawer = document.body.appendChild(document.createElement('div'))
      drawer.setAttribute('data-lens-drawer', '')
      try {
        newEntryButton().focus()
        await user.keyboard('{Escape}')
        expect(shownCard()).toBeInTheDocument()
      } finally {
        drawer.remove()
      }
    })
  })

  describe('o Salvar que responde tarde', () => {
    type Created = Awaited<ReturnType<typeof api.transactions.create>>
    /** A gravação só responde quando o teste manda. */
    function slowCreate() {
      let answer: (value: Created) => void = () => {}
      vi.mocked(api.transactions.create).mockReturnValue(new Promise((resolve) => (answer = resolve)))
      return (value: Created) => act(async () => answer(value))
    }
    const shownCard = () => screen.queryByRole('region', { name: 'Entendi assim' })

    it('enquanto grava, o X fica desligado, e o Esc no card e no campo não fecha o card', async () => {
      const { user } = show()
      const { field, region } = await readLunch(user)
      const answer = slowCreate()
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      expect(within(region).getByRole('button', { name: 'Fechar' })).toBeDisabled()
      within(region)
        .getByRole('button', { name: /^Valor:/ })
        .focus()
      await user.keyboard('{Escape}')
      expect(shownCard()).toBeInTheDocument()
      field.focus()
      await user.keyboard('{Escape}')
      expect(shownCard()).toBeInTheDocument()
      await answer([entry()])
      expect(shownCard()).not.toBeInTheDocument()
      expect(field).toHaveValue('')
      expect(api.transactions.create).toHaveBeenCalledTimes(1)
    })

    it('enquanto grava, o Esc com o foco fora do campo e do card também não fecha o card', async () => {
      const { user } = show()
      const { region } = await readLunch(user)
      const answer = slowCreate()
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      screen.getByRole('button', { name: 'Novo lançamento' }).focus()
      await user.keyboard('{Escape}')
      expect(shownCard()).toBeInTheDocument()
      await answer([entry()])
      expect(shownCard()).not.toBeInTheDocument()
    })

    it('recusado, a trava sai: o Esc no campo volta a fechar o card', async () => {
      const { user } = show()
      const { field, region } = await readLunch(user)
      vi.mocked(api.transactions.create).mockRejectedValueOnce(new ApiError(500, 'O servidor não respondeu.'))
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(within(region).getByRole('alert')).toHaveTextContent('O servidor não respondeu.'))
      field.focus()
      await user.keyboard('{Escape}')
      expect(shownCard()).not.toBeInTheDocument()
      expect(field).toHaveValue('gastei 32 no almoço')
    })

    it('recusado com o card na tela, a frase ainda é dele: gravado na segunda vez, o campo limpa', async () => {
      const { user } = show()
      const { field, region } = await readLunch(user)
      vi.mocked(api.transactions.create).mockRejectedValueOnce(new ApiError(500, 'O servidor não respondeu.'))
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(within(region).getByRole('alert')).toHaveTextContent('O servidor não respondeu.'))
      vi.mocked(api.transactions.create).mockResolvedValueOnce([entry()])
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(shownCard()).not.toBeInTheDocument())
      expect(field).toHaveValue('')
    })

    it('uma frase nova mandada enquanto o card grava: a resposta do Salvar não apaga a frase nem o card novos', async () => {
      const { user } = show()
      const { field, region } = await readLunch(user)
      const answer = slowCreate()
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      let parsed: (value: TransactionDraft) => void = () => {}
      vi.mocked(api.transactions.parse).mockReturnValue(new Promise((resolve) => (parsed = resolve)))
      await user.clear(field)
      await user.type(field, 'uber 18{Enter}')
      // A gravação responde antes da leitura nova: ela não pode descartar a leitura que ainda vem.
      await answer([entry()])
      await act(async () => parsed({ ...LUNCH, description: 'Uber', amount_cents: 1800 }))
      expect(await screen.findByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
      expect(field).toHaveValue('uber 18')
    })

    it('na tela de toque, a resposta do Salvar com a frase nova já mandada não leva o foco para Novo lançamento', async () => {
      touchScreen()
      const { user } = show()
      const { field, region } = await readLunch(user)
      const answer = slowCreate()
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      let parsed: (value: TransactionDraft) => void = () => {}
      vi.mocked(api.transactions.parse).mockReturnValue(new Promise((resolve) => (parsed = resolve)))
      await user.clear(field)
      await user.type(field, 'uber 18{Enter}')
      await answer([entry()])
      expect(screen.getByRole('button', { name: 'Novo lançamento' })).not.toHaveFocus()
      await act(async () => parsed({ ...LUNCH, description: 'Uber', amount_cents: 1800 }))
      expect(await screen.findByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
    })

    it('com a próxima frase já escrita no campo, o Salvar do card fecha o card e deixa a frase nova', async () => {
      const { user } = show()
      const { field, region } = await readLunch(user)
      await user.clear(field)
      await user.type(field, 'padaria 12 no débito')
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(shownCard()).not.toBeInTheDocument())
      expect(field).toHaveValue('padaria 12 no débito')
    })

    it('com o antigo e o novo gravando, a resposta do antigo não tira a trava do novo', async () => {
      const { user } = show()
      const { field, region } = await readLunch(user)
      let first: (value: Created) => void = () => {}
      let second: (value: Created) => void = () => {}
      vi.mocked(api.transactions.create)
        .mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
        .mockReturnValueOnce(new Promise((resolve) => (second = resolve)))
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      vi.mocked(api.transactions.parse).mockResolvedValue({ ...LUNCH, description: 'Uber', amount_cents: 1800 })
      await user.clear(field)
      await user.type(field, 'uber 18{Enter}')
      const card = await screen.findByRole('region', { name: 'Entendi assim' })
      await user.click(await within(card).findByRole('button', { name: 'Salvar' }))
      await act(async () => first([entry()]))
      field.focus()
      await user.keyboard('{Escape}')
      expect(shownCard()).toBeInTheDocument()
      await act(async () => second([entry()]))
      expect(shownCard()).not.toBeInTheDocument()
      expect(field).toHaveValue('')
    })

    it('o card novo não herda a trava do antigo: com o antigo ainda gravando, o Esc no campo fecha o novo', async () => {
      const { user } = show()
      const { field, region } = await readLunch(user)
      const answer = slowCreate()
      await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
      vi.mocked(api.transactions.parse).mockResolvedValue({ ...LUNCH, description: 'Uber', amount_cents: 1800 })
      await user.clear(field)
      await user.type(field, 'uber 18{Enter}')
      await screen.findByRole('region', { name: 'Entendi assim' })
      expect(field).toHaveFocus()
      await user.keyboard('{Escape}')
      expect(shownCard()).not.toBeInTheDocument()
      await answer([entry()])
      expect(field).toHaveValue('uber 18')
    })
  })

  it('"Corrigir" abre Novo lançamento com o rascunho, e salvar ali limpa o campo e tira o card', async () => {
    const { user } = show()
    const { field, region } = await readLunch(user)
    await user.click(await within(region).findByRole('button', { name: 'Corrigir' }))
    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(within(dialog).getByLabelText('Descrição')).toHaveValue('Almoço')
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(field).toHaveValue(''))
    expect(screen.queryByRole('region', { name: 'Entendi assim', hidden: true })).not.toBeInTheDocument()
    expect(api.transactions.create).toHaveBeenCalledTimes(1)
  })

  it('"Corrigir" e cancelar trazem o card de volta como estava, com as correções, e o foco no Corrigir', async () => {
    const { user } = show()
    const { field, region } = await readLunch(user)
    await user.click(await within(region).findByRole('button', { name: /^Dia: Hoje/ }))
    await user.click(screen.getByRole('button', { name: 'Ontem' }))
    await user.click(within(region).getByRole('button', { name: 'Corrigir' }))
    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(within(dialog).getByLabelText('Data')).toHaveValue('2026-11-29')
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).not.toBeInTheDocument())
    const back = screen.getByRole('region', { name: 'Entendi assim' })
    expect(within(back).getByRole('button', { name: /^Dia: Ontem/ })).toBeInTheDocument()
    await waitFor(() => expect(within(back).getByRole('button', { name: 'Corrigir' })).toHaveFocus())
    expect(field).toHaveValue('gastei 32 no almoço')

    await user.click(
      within(screen.getByRole('group', { name: 'Atalhos' })).getByRole('button', { name: 'Novo lançamento' }),
    )
    const empty = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(within(empty).getByLabelText('Descrição')).toHaveValue('')
  })

  it('sem cartão ativo, os Atalhos não têm Pagar fatura', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([card({ archived: true })])
    show()
    await screen.findByText(/^Vai (sobrar|faltar)/)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    const shortcuts = screen.getByRole('group', { name: 'Atalhos' })
    expect(
      within(shortcuts)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Novo lançamento'])
  })

  it('com um cartão ativo, Pagar fatura vem depois de Novo lançamento e abre a fatura a pagar', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([card({ id: 2, name: 'PicPay' })])
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [PICPAY] }))
    const { user } = show()
    const shortcuts = screen.getByRole('group', { name: 'Atalhos' })
    const pay = await within(shortcuts).findByRole('button', { name: 'Pagar fatura' })
    expect(
      within(shortcuts)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Novo lançamento', 'Pagar fatura'])
    expect(pay).toHaveClass('today-chip')
    await user.click(pay)
    expect(await screen.findByRole('dialog', { name: 'Fatura PicPay' })).toBeInTheDocument()
  })

  describe('com voz no navegador', () => {
    const Fake = installFakeSpeech()

    it('o microfone pede o aviso da primeira vez, e a frase falada vai para o Entendi assim', async () => {
      vi.mocked(api.categories.list).mockResolvedValue([MEAL])
      vi.mocked(api.transactions.parse).mockResolvedValue(LUNCH)
      const { user } = show()
      await user.click(screen.getByRole('button', { name: 'Falar' }))
      const notice = screen.getByRole('dialog', { name: 'Antes de falar' })
      expect(Fake.instances).toHaveLength(0)
      await user.click(within(notice).getByRole('button', { name: 'Continuar' }))
      const recognition = Fake.instances.at(-1)!
      expect(recognition.start).toHaveBeenCalledTimes(1)
      act(() => recognition.emitStart())
      expect(screen.getByRole('button', { name: 'Falar' })).toHaveAttribute('aria-pressed', 'true')
      act(() => recognition.emitResult('gastei 32 no almoço', true))
      act(() => recognition.emitEnd())
      expect(api.transactions.parse).toHaveBeenCalledWith({ text: 'gastei 32 no almoço', today: '2026-11-30' })
      expect(await screen.findByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'Lançar com uma frase' })).toHaveValue('gastei 32 no almoço')
    })

    it('o aviso é da conta: o aceito por outra conta neste navegador não vale, o da conta logada vale', async () => {
      rememberNotice('bia')
      const first = show()
      await first.user.click(screen.getByRole('button', { name: 'Falar' }))
      expect(screen.getByRole('dialog', { name: 'Antes de falar' })).toBeInTheDocument()
      expect(Fake.instances).toHaveLength(0)
      first.unmount()

      rememberNotice('ana')
      const again = show()
      await again.user.click(screen.getByRole('button', { name: 'Falar' }))
      expect(screen.queryByRole('dialog', { name: 'Antes de falar' })).not.toBeInTheDocument()
      expect(Fake.instances.at(-1)!.start).toHaveBeenCalledTimes(1)
    })

    it('a gaveta da lente aberta corta a escuta da Hoje: a frase dita depois não vira card escondido', async () => {
      rememberNotice('ana')
      vi.mocked(api.categories.list).mockResolvedValue([MEAL])
      vi.mocked(api.transactions.parse).mockResolvedValue(LUNCH)
      const { user, setDrawer } = showInShell()
      await user.click(screen.getByRole('button', { name: 'Falar' }))
      const recognition = Fake.instances.at(-1)!
      act(() => recognition.emitStart())
      setDrawer(true)
      expect(recognition.abort).toHaveBeenCalledTimes(1)
      act(() => recognition.emitResult('gastei 32 no almoço', true))
      act(() => recognition.emitEnd())
      setDrawer(false)
      expect(api.transactions.parse).not.toHaveBeenCalled()
      expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Falar' })).toHaveAttribute('aria-pressed', 'false')
    })

    it('depois do erro da voz, escrever e mandar uma frase tira o erro', async () => {
      vi.mocked(api.categories.list).mockResolvedValue([MEAL])
      vi.mocked(api.transactions.parse).mockResolvedValue(LUNCH)
      const { user } = show()
      await user.click(screen.getByRole('button', { name: 'Falar' }))
      await user.click(
        within(screen.getByRole('dialog', { name: 'Antes de falar' })).getByRole('button', { name: 'Continuar' }),
      )
      const recognition = Fake.instances.at(-1)!
      act(() => recognition.emitStart())
      act(() => recognition.emitError('no-speech'))
      expect(screen.getByRole('alert')).toHaveTextContent('Não ouvi nada. Tente de novo.')
      // A pessoa desiste da voz e escreve: o erro já não fala do que está na tela.
      const field = screen.getByRole('textbox', { name: 'Lançar com uma frase' })
      await user.type(field, 'gastei 32 no almoço')
      expect(screen.queryByText('Não ouvi nada. Tente de novo.')).not.toBeInTheDocument()
      await user.type(field, '{Enter}')
      expect(await screen.findByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
      expect(screen.queryByText('Não ouvi nada. Tente de novo.')).not.toBeInTheDocument()
    })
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
