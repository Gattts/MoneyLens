import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthContext } from '@/features/auth/auth-context'
import { leftover } from '@/features/dashboard/test-data'
import { alert, alerts } from '@/features/limits/test-data'
import { rememberNotice, VOICE_FALLBACK_HINT } from '@/features/quick-entry/speech'
import { card } from '@/features/today/test-data'
import { api } from '@/lib/api'
import { todayIso } from '@/lib/dates'
import type { Category, TransactionDraft } from '@/lib/types'
import { installFakeSpeech } from '@/test/fake-speech'

import { AppLayout } from './AppLayout'
import { useLensDrawerOpen } from './shell-context'

vi.mock('sonner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('sonner')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      alerts: { list: vi.fn(), read: vi.fn() },
      notices: { list: vi.fn(), read: vi.fn(), close: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      leftover: { get: vi.fn() },
      goals: { ...original.api.goals, list: vi.fn() },
      transactions: { ...original.api.transactions, parse: vi.fn(), create: vi.fn() },
    },
  }
})
vi.mocked(api.alerts.list).mockResolvedValue({ unread: 0, items: [] })
vi.mocked(api.notices.list).mockResolvedValue({ unread: 0, items: [] })
vi.mocked(api.categories.list).mockResolvedValue([])
vi.mocked(api.cards.list).mockResolvedValue([])
vi.mocked(api.goals.list).mockResolvedValue([])

function renderLayout(isAdmin: boolean, path = '/') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AuthContext.Provider
          value={{
            user: { username: 'ana', is_admin: isAdmin, palette: 'cobre', theme_mode: 'auto' },
            logout: vi.fn(),
          }}
        >
          <AppLayout />
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AppLayout', () => {
  it('a barra tem só Hoje, Finanças e Metas, e não tem Mais', () => {
    renderLayout(false)
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    expect(
      within(dock)
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-label') ?? link.textContent),
    ).toEqual(['Hoje', 'Finanças', 'Metas'])
    expect(within(dock).queryByRole('button', { name: 'Mais' })).not.toBeInTheDocument()
  })

  it.each([
    ['/', 'Hoje'],
    ['/financas', 'Finanças'],
    ['/faturas/7', 'Finanças'],
    ['/metas', 'Metas'],
    ['/configuracoes', null],
    ['/categorias', null],
  ])('em %s, a barra acende %s', (path, name) => {
    renderLayout(false, path)
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    const lit = within(dock)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page')
    expect(lit.map((link) => link.getAttribute('aria-label') ?? link.textContent)).toEqual(name ? [name] : [])
  })

  it.each([
    ['/financas', true],
    ['/lancamentos', true],
    ['/faturas/7', true],
    ['/categorias', false],
    ['/', false],
    ['/metas', false],
    ['/configuracoes', false],
  ])('as abas de Finanças em %s: %s', (path, shown) => {
    renderLayout(false, path)
    const tabs = screen.queryByRole('navigation', { name: 'Finanças' })
    if (shown) expect(tabs).toBeInTheDocument()
    else expect(tabs).not.toBeInTheDocument()
  })

  it('as abas de Finanças ficam no alto do conteúdo, antes da página', () => {
    renderLayout(false, '/lancamentos')
    expect(screen.getByRole('main').firstElementChild).toBe(screen.getByRole('navigation', { name: 'Finanças' }))
  })

  it.each([
    ['/financas', true],
    ['/lancamentos', true],
    ['/planejamento', true],
    ['/', false],
    ['/fixas', false],
    ['/cartoes', false],
  ])('a pílula do mês aparece em /financas, /lancamentos e /planejamento, e não em /: em %s, %s', (path, shown) => {
    renderLayout(false, path)
    const pill = screen.queryByRole('group', { name: 'Escolher mês' })
    if (shown) expect(pill).toBeInTheDocument()
    else expect(pill).not.toBeInTheDocument()
  })

  it('o mês acompanha só as páginas com mês, e não vai para a Hoje', () => {
    renderLayout(false, '/lancamentos?mes=2026-10')
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(dock).getByRole('link', { name: 'Hoje' })).toHaveAttribute('href', '/')
    expect(within(dock).getByRole('link', { name: 'Finanças' })).toHaveAttribute('href', '/financas?mes=2026-10')
    expect(within(dock).getByRole('link', { name: 'Metas' })).toHaveAttribute('href', '/metas')
    const tabs = screen.getByRole('navigation', { name: 'Finanças' })
    expect(within(tabs).getByRole('link', { name: 'Planejamento' })).toHaveAttribute(
      'href',
      '/planejamento?mes=2026-10',
    )
    expect(within(tabs).getByRole('link', { name: 'Fixas' })).toHaveAttribute('href', '/fixas')
  })

  it('na Hoje, a barra do topo não fica presa e usa as cores do texto da capa', () => {
    renderLayout(false, '/')
    expect(screen.getByRole('banner')).not.toHaveClass('sticky')
    expect(screen.getByRole('banner')).toHaveClass('today-topbar')
  })

  it('nas outras páginas, a barra do topo continua presa, com as cores da paleta', () => {
    renderLayout(false, '/financas')
    expect(screen.getByRole('banner')).toHaveClass('sticky')
    expect(screen.getByRole('banner')).not.toHaveClass('today-topbar')
  })

  it.each([
    ['/Lancamentos/', 'Lançamentos'],
    ['/lancamentos/', 'Lançamentos'],
    ['//financas', 'Resumo'],
    ['/FATURAS/7', 'Lançamentos'],
  ])(
    'maiúscula, barra no fim ou barra repetida vão para o endereço certo: em %s, as abas aparecem com %s acesa',
    (path, tab) => {
      renderLayout(false, path)
      const tabs = screen.getByRole('navigation', { name: 'Finanças' })
      expect(within(tabs).getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page')
      const dock = screen.getByRole('navigation', { name: 'Principal' })
      expect(within(dock).getByRole('link', { name: 'Finanças' })).toHaveAttribute('aria-current', 'page')
    },
  )

  it('o endereço certo mantém o mês, e em // a Hoje abre com a barra do topo da capa', () => {
    renderLayout(false, '/Lancamentos/?mes=2026-10')
    const tabs = screen.getByRole('navigation', { name: 'Finanças' })
    expect(within(tabs).getByRole('link', { name: 'Planejamento' })).toHaveAttribute(
      'href',
      '/planejamento?mes=2026-10',
    )
    cleanup()
    renderLayout(false, '//')
    expect(screen.getByRole('banner')).toHaveClass('today-topbar')
  })

  it('a barra do topo tem o olho, o sino, o claro/escuro e o menu da conta', () => {
    renderLayout(false)
    const top = screen.getByRole('banner')
    for (const name of ['Ocultar valores', 'Avisos', 'Usar tema escuro', 'Menu da conta'])
      expect(within(top).getByRole('button', { name })).toBeInTheDocument()
  })

  it('a barra flutuante desfoca o que passa por baixo (na Lente ela é translúcida)', () => {
    renderLayout(false)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(nav).toHaveClass('max-md:backdrop-blur-md') // no celular, a pílula é o próprio nav
    expect(nav.parentElement).toHaveClass('md:backdrop-blur-md') // no computador, a pílula leva a lente junto
  })

  it('a lente fica junto da barra flutuante', () => {
    renderLayout(false)
    expect(screen.getByRole('button', { name: 'Criar' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('o Lançamento da lente abre a janela ali mesmo, com o mês da página', async () => {
    renderLayout(false, '/lancamentos?mes=2026-10')
    await userEvent.click(screen.getByRole('button', { name: 'Criar' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Lançamento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(await within(dialog).findByLabelText('Data')).toHaveValue('2026-10-01')
    // A janela é modal: o resto da tela, inclusive a lente, sai do alcance (por isso o hidden aqui).
    expect(screen.queryByRole('button', { name: 'Criar' })).not.toBeInTheDocument()
    expect(screen.getByRole('main', { hidden: true })).toHaveAttribute('data-route', '/lancamentos')
  })

  it('numa página sem mês, o Lançamento da lente usa o mês atual', async () => {
    renderLayout(false, '/fixas?mes=2020-01')
    await userEvent.click(screen.getByRole('button', { name: 'Criar' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Lançamento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(await within(dialog).findByLabelText('Data')).toHaveValue(todayIso())
  })

  it('o conteúdo informa a rota que está na tela (os testes de ponta a ponta esperam por ela)', () => {
    renderLayout(false, '/lancamentos?mes=2026-10')
    expect(screen.getByRole('main')).toHaveAttribute('data-route', '/lancamentos')
  })

  it('na Hoje, o aviso rápido do sino ao entrar espera; fora dela, ele aparece', async () => {
    sessionStorage.clear()
    vi.mocked(toast).mockClear()
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert({ id: 1 })]))
    try {
      renderLayout(false, '/')
      await vi.waitFor(() => expect(api.alerts.list).toHaveBeenCalled())
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
      expect(toast).not.toHaveBeenCalled()
      cleanup()
      renderLayout(false, '/financas')
      await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('Você tem 1 aviso'))
    } finally {
      vi.mocked(api.alerts.list).mockResolvedValue({ unread: 0, items: [] })
      sessionStorage.clear()
    }
  })

  it('pelo Ver pendências da Hoje (o #pendencias), a contagem do sino não aparece na chegada nem na página seguinte', async () => {
    sessionStorage.clear()
    vi.mocked(toast).mockClear()
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert({ id: 1 })]))
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={['/']}>
            <AuthContext.Provider
              value={{
                user: { username: 'ana', is_admin: false, palette: 'cobre', theme_mode: 'auto' },
                logout: vi.fn(),
              }}
            >
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<Link to="/financas#pendencias">Ver pendências</Link>} />
                  <Route path="/financas" element={<Link to="/lancamentos">Página Resumo</Link>} />
                  <Route path="/lancamentos" element={<p>Página Lançamentos</p>} />
                </Route>
              </Routes>
            </AuthContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>,
      )
      await vi.waitFor(() => expect(api.alerts.list).toHaveBeenCalled())
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
      await userEvent.click(screen.getByRole('link', { name: 'Ver pendências' }))
      await screen.findByRole('link', { name: 'Página Resumo' })
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
      expect(toast).not.toHaveBeenCalled()
      await userEvent.click(screen.getByRole('link', { name: 'Página Resumo' }))
      await screen.findByText('Página Lançamentos')
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
      expect(toast).not.toHaveBeenCalled()
    } finally {
      vi.mocked(api.alerts.list).mockResolvedValue({ unread: 0, items: [] })
      sessionStorage.clear()
    }
  })

  it.each(['/financas#pendencias', '/lancamentos#pendencias'])(
    'abrir %s sem ter passado pela Hoje (um link de fora) mostra a contagem do sino',
    async (path) => {
      sessionStorage.clear()
      vi.mocked(toast).mockClear()
      vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert({ id: 1 })]))
      try {
        renderLayout(false, path)
        await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('Você tem 1 aviso'))
      } finally {
        vi.mocked(api.alerts.list).mockResolvedValue({ unread: 0, items: [] })
        sessionStorage.clear()
      }
    },
  )

  it('a marca do app é MoneyLens', () => {
    renderLayout(false)
    expect(screen.getAllByText('MoneyLens').length).toBeGreaterThan(0)
    expect(screen.queryByText('Financeiro')).not.toBeInTheDocument()
  })

  it('os itens da barra e as abas de Finanças afundam ao pressionar', () => {
    renderLayout(false, '/financas')
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    for (const link of within(dock).getAllByRole('link')) expect(link).toHaveClass('motion-press')
    const tabs = screen.getByRole('navigation', { name: 'Finanças' })
    for (const link of within(tabs).getAllByRole('link')) expect(link).toHaveClass('motion-press')
  })

  it('cada página entra num bloco novo (que anima na chegada); trocar o mês não refaz o bloco', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/lancamentos?mes=2026-10']}>
          <AuthContext.Provider
            value={{
              user: { username: 'ana', is_admin: false, palette: 'cobre', theme_mode: 'auto' },
              logout: vi.fn(),
            }}
          >
            <Routes>
              <Route element={<AppLayout />}>
                <Route path="/" element={<p>Página Hoje</p>} />
                <Route path="/lancamentos" element={<p>Página Lançamentos</p>} />
              </Route>
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const block = (await screen.findByText('Página Lançamentos')).closest('[data-page]')
    expect(block?.parentElement).toBe(screen.getByRole('main'))
    await userEvent.click(screen.getByRole('button', { name: 'Próximo mês' }))
    expect(screen.getByText('Página Lançamentos').closest('[data-page]')).toBe(block)
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    await userEvent.click(within(dock).getByRole('link', { name: 'Hoje' }))
    const next = (await screen.findByText('Página Hoje')).closest('[data-page]')
    expect(next).not.toBeNull()
    expect(next).not.toBe(block)
  })
})

/** Uma tela de computador: só a pergunta da largura muda. */
function desktop() {
  const real = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) =>
    query === '(min-width: 48rem)' ? ({ ...real(query), matches: true } as MediaQueryList) : real(query),
  )
}

/** O React Query avisa a tela por um setTimeout(0): espera os cartões chegarem ao Shell. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

describe('AppLayout: Pagar fatura na lente', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.mocked(api.cards.list).mockResolvedValue([])
  })

  it('no computador, com um cartão ativo, o 5º atalho abre o Pagar fatura ali mesmo', async () => {
    desktop()
    vi.mocked(api.cards.list).mockResolvedValue([card()])
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [] }))
    renderLayout(false, '/lancamentos')
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Criar' }))
    await user.click(screen.getByRole('menuitem', { name: 'Pagar fatura' }))
    const dialog = await screen.findByRole('dialog', { name: 'Qual fatura?' })
    expect(await within(dialog).findByText('Nenhuma fatura para pagar até 24/12.')).toBeInTheDocument()
    expect(screen.getByRole('main', { hidden: true })).toHaveAttribute('data-route', '/lancamentos')
  })

  it('sem cartão ativo, a lente fica com 4 atalhos', async () => {
    desktop()
    vi.mocked(api.cards.list).mockResolvedValue([card({ archived: true })])
    renderLayout(false, '/lancamentos')
    await settle()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Criar' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Lançamento',
      'Fixa',
      'Importar',
      'Meta',
    ])
  })
})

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
  date: todayIso(),
  payment_method: 'pix',
  card_id: null,
  category_id: 10,
}

const MARKET = { ...MEAL, id: 11, name: 'Mercado', icon: '🛒', default_bucket: 'needs' } as Category

const PHRASE = 'gastei 32 no almoço'
const fieldOrNull = () => screen.queryByRole('textbox', { name: 'Lançar com uma frase' })
const dockNav = () => screen.queryByRole('navigation', { name: 'Principal' })

describe('AppLayout: a gaveta da lente no celular', () => {
  const Recognition = installFakeSpeech()

  beforeEach(() => {
    vi.mocked(api.categories.list).mockResolvedValue([MEAL])
    vi.mocked(api.transactions.parse).mockReset().mockResolvedValue(LUNCH)
    vi.mocked(api.transactions.create).mockReset().mockResolvedValue([])
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.mocked(api.categories.list).mockResolvedValue([])
    localStorage.clear()
  })

  /** Em Lançamentos (sem o campo da Hoje), toca na lente. */
  async function openDrawer() {
    renderLayout(false, '/lancamentos')
    const user = userEvent.setup()
    const lens = screen.getByRole('button', { name: 'Criar' })
    await user.click(lens)
    return { user, lens, field: screen.getByRole('textbox', { name: 'Lançar com uma frase' }) }
  }

  /** Abre a gaveta, escreve a frase do almoço, dá Enter e espera o "Entendi assim". */
  async function readLunch() {
    const opened = await openDrawer()
    await opened.user.type(opened.field, `${PHRASE}{Enter}`)
    const region = await screen.findByRole('region', { name: 'Entendi assim' })
    return { ...opened, region }
  }

  /** Segura a lente pelos 450 ms do segurar (com o aviso da voz já aceito). */
  function hold() {
    rememberNotice('ana')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    renderLayout(false, '/lancamentos')
    const lens = screen.getByRole('button', { name: 'Criar' })
    fireEvent.pointerDown(lens)
    act(() => {
      vi.advanceTimersByTime(450)
    })
    return lens
  }

  it('a página sabe quando a gaveta está aberta (a Hoje esconde o campo e o card dela)', async () => {
    function Probe() {
      return <p>{useLensDrawerOpen() ? 'gaveta aberta' : 'gaveta fechada'}</p>
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/lancamentos']}>
          <AuthContext.Provider
            value={{
              user: { username: 'ana', is_admin: false, palette: 'cobre', theme_mode: 'auto' },
              logout: vi.fn(),
            }}
          >
            <Routes>
              <Route element={<AppLayout />}>
                <Route path="*" element={<Probe />} />
              </Route>
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    expect(screen.getByText('gaveta fechada')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Criar' }))
    expect(screen.getByText('gaveta aberta')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.getByText('gaveta fechada')).toBeInTheDocument()
  })

  it('o toque põe o campo no lugar dos itens da barra, e abre os atalhos', async () => {
    const { lens } = await openDrawer()
    expect(dockNav()).not.toBeInTheDocument()
    expect(fieldOrNull()).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem')).toHaveLength(4)
    expect(lens).toHaveAttribute('aria-expanded', 'true')
  })

  it('com o teclado aberto, a gaveta recebe a altura dele, para subir acima', async () => {
    // A área visível, de mentira: o teclado tira 300 px de baixo (o jsdom não tem uma).
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: Object.assign(new EventTarget(), { height: window.innerHeight - 300, offsetTop: 0 }),
    })
    try {
      await openDrawer()
      const drawer = document.querySelector<HTMLElement>('[data-lens-drawer]')
      expect(drawer?.style.getPropertyValue('--keyboard-inset')).toBe('300px')
    } finally {
      Reflect.deleteProperty(window, 'visualViewport')
    }
  })

  it.each([
    [2, true],
    [3, false],
  ])('com %i leituras da conta já contadas, o card da gaveta traz a dica: %s', async (counted, shown) => {
    localStorage.setItem('moneylens:entendi-dica', JSON.stringify({ ana: counted, bia: 0 }))
    const { region } = await readLunch()
    await within(region).findByRole('button', { name: /^Valor/ })
    expect(within(region).queryByText('Clique num pedaço para corrigir.') !== null).toBe(shown)
  })

  it('a frase mostra o Entendi assim na gaveta e fecha o leque', async () => {
    const { region } = await readLunch()
    expect(region.closest('[data-lens-drawer]')).not.toBeNull()
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: PHRASE, today: todayIso() })
  })

  it('depois de salvar, a gaveta fecha, os itens voltam e o foco fica na lente', async () => {
    const { user, region, lens } = await readLunch()
    await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(dockNav()).toBeInTheDocument())
    expect(api.transactions.create).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
    expect(fieldOrNull()).not.toBeInTheDocument()
    await waitFor(() => expect(lens).toHaveFocus())
    expect(lens).toHaveAttribute('aria-expanded', 'false')
    // O campo foi limpo: reabrir a gaveta não traz a frase salva.
    await user.click(lens)
    expect(fieldOrNull()).toHaveValue('')
  })

  it('"Corrigir" abre Novo lançamento por cima da gaveta; cancelar a deixa com o card como estava, com as correções', async () => {
    const { user, region } = await readLunch()
    await user.click(await within(region).findByRole('button', { name: /^Dia: Hoje/ }))
    await user.click(screen.getByRole('button', { name: 'Ontem' }))
    await user.click(within(region).getByRole('button', { name: 'Corrigir' }))
    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(within(dialog).getByLabelText('Descrição')).toHaveValue('Almoço')
    // O toque dentro da janela não fecha a gaveta por baixo dela.
    await user.click(within(dialog).getByLabelText('Descrição'))
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).not.toBeInTheDocument())
    const back = screen.getByRole('region', { name: 'Entendi assim' })
    expect(back.closest('[data-lens-drawer]')).not.toBeNull()
    expect(within(back).getByRole('button', { name: /^Dia: Ontem/ })).toBeInTheDocument()
    expect(fieldOrNull()).toHaveValue(PHRASE)
  })

  it.each(['Continuar editando', 'Descartar'])(
    'na janela do "Corrigir", o toque em "%s" da confirmação não fecha a gaveta por baixo',
    async (choice) => {
      const { user, region } = await readLunch()
      await user.click(await within(region).findByRole('button', { name: /^Dia: Hoje/ }))
      await user.click(screen.getByRole('button', { name: 'Ontem' }))
      await user.click(within(region).getByRole('button', { name: 'Corrigir' }))
      const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
      await user.type(within(dialog).getByLabelText('Descrição'), ' no centro')
      await user.click(within(dialog).getByRole('button', { name: /close|fechar/i }))
      const confirm = await screen.findByRole('alertdialog', { name: 'Descartar o que foi digitado?' })
      await user.click(within(confirm).getByRole('button', { name: choice }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      if (choice === 'Descartar') {
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).not.toBeInTheDocument())
      } else {
        expect(screen.getByRole('dialog', { name: 'Novo lançamento' })).toBeInTheDocument()
        await user.click(
          within(screen.getByRole('dialog', { name: 'Novo lançamento' })).getByRole('button', { name: 'Cancelar' }),
        )
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).not.toBeInTheDocument())
      }
      const back = screen.getByRole('region', { name: 'Entendi assim' })
      expect(back.closest('[data-lens-drawer]')).not.toBeNull()
      expect(within(back).getByRole('button', { name: /^Dia: Ontem/ })).toBeInTheDocument()
    },
  )

  it('"Corrigir" e salvar na janela fecham a gaveta e limpam a frase; o atalho depois abre a janela vazia', async () => {
    const { user, region, lens } = await readLunch()
    await user.click(await within(region).findByRole('button', { name: 'Corrigir' }))
    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).not.toBeInTheDocument())
    expect(api.transactions.create).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('region', { name: 'Entendi assim', hidden: true })).not.toBeInTheDocument()
    expect(dockNav()).toBeInTheDocument()
    await waitFor(() => expect(lens).toHaveFocus())
    await user.click(lens)
    expect(fieldOrNull()).toHaveValue('')
    // O atalho Lançamento abre a janela vazia, sem o rascunho do "Corrigir".
    await user.click(screen.getByRole('menuitem', { name: 'Lançamento' }))
    const empty = await screen.findByRole('dialog', { name: 'Novo lançamento' })
    expect(within(empty).getByLabelText('Descrição')).toHaveValue('')
  })

  it('corrigir um pedaço na gaveta: o toque na opção e o Esc no controle não fecham o card nem a gaveta', async () => {
    vi.mocked(api.categories.list).mockResolvedValue([MEAL, MARKET])
    const { user, region } = await readLunch()
    await user.click(await within(region).findByRole('button', { name: 'Categoria: 🍽️ Comida fora' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Categoria' })).getByRole('button', { name: '🛒 Mercado' }),
    )
    expect(await within(region).findByRole('button', { name: 'Categoria: 🛒 Mercado' })).toBeInTheDocument()
    expect(fieldOrNull()).toBeInTheDocument()

    // O Esc fecha só o controle aberto: o card, com a correção, e a gaveta ficam.
    await user.click(within(region).getByRole('button', { name: 'Categoria: 🛒 Mercado' }))
    expect(screen.getByRole('dialog', { name: 'Categoria' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Categoria' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
    expect(fieldOrNull()).toBeInTheDocument()
  })

  it('o X do card fecha só o card: a frase fica no campo, que ganha o foco', async () => {
    const { user, region, field } = await readLunch()
    await user.click(within(region).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
    expect(field).toHaveValue(PHRASE)
    expect(field).toHaveFocus()
  })

  it('o Esc fecha a gaveta e devolve o foco à lente', async () => {
    const { user, field, lens } = await openDrawer()
    await user.click(field)
    await user.keyboard('{Escape}')
    expect(dockNav()).toBeInTheDocument()
    expect(fieldOrNull()).not.toBeInTheDocument()
    await waitFor(() => expect(lens).toHaveFocus())
  })

  it('fechar a gaveta enquanto o card grava: a resposta não fecha a gaveta reaberta nem apaga a frase nova', async () => {
    const { user, region, lens } = await readLunch()
    let answer: (value: Awaited<ReturnType<typeof api.transactions.create>>) => void = () => {}
    vi.mocked(api.transactions.create).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
    await user.click(lens)
    expect(fieldOrNull()).not.toBeInTheDocument()
    await user.click(lens)
    const again = screen.getByRole('textbox', { name: 'Lançar com uma frase' })
    await user.clear(again)
    await user.type(again, 'uber 18')
    await act(async () => answer([]))
    expect(fieldOrNull()).toHaveValue('uber 18')
  })

  it('fechar a gaveta enquanto o card grava: a recusa que chega depois avisa, com a descrição e o motivo', async () => {
    const { user, region, lens } = await readLunch()
    let refuse: (reason: unknown) => void = () => {}
    vi.mocked(api.transactions.create).mockReturnValue(new Promise((_, reject) => (refuse = reject)))
    vi.mocked(toast.error).mockReset()
    await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
    await user.click(lens)
    expect(fieldOrNull()).not.toBeInTheDocument()
    await act(async () => refuse(new Error('sem rede')))
    expect(toast.error).toHaveBeenCalledWith('O lançamento "Almoço" não foi salvo. Erro inesperado. Tente de novo.')
  })

  it('com o card da gaveta gravando, o Esc não fecha o card nem a gaveta', async () => {
    const { user, region, field } = await readLunch()
    let answer: (value: Awaited<ReturnType<typeof api.transactions.create>>) => void = () => {}
    vi.mocked(api.transactions.create).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
    field.focus()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
    expect(fieldOrNull()).toBeInTheDocument()
    // Gravado, o card era o da tela: a gaveta fecha.
    await act(async () => answer([]))
    expect(fieldOrNull()).not.toBeInTheDocument()
  })

  it('fechar a gaveta enquanto o card grava, com a mesma frase no campo: gravado, a frase sai do campo', async () => {
    const { user, region, lens } = await readLunch()
    let answer: (value: Awaited<ReturnType<typeof api.transactions.create>>) => void = () => {}
    vi.mocked(api.transactions.create).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await user.click(await within(region).findByRole('button', { name: 'Salvar' }))
    await user.click(lens)
    expect(fieldOrNull()).not.toBeInTheDocument()
    await user.click(lens)
    expect(fieldOrNull()).toHaveValue(PHRASE)
    // Já gravada, a frase deixada no campo seria mandada de novo: o lançamento entraria duas vezes.
    await act(async () => answer([]))
    expect(fieldOrNull()).toHaveValue('')
    // A gaveta reaberta é de outra vez: ela fica.
    expect(fieldOrNull()).toBeInTheDocument()
  })

  it('com o card aberto, o Esc fecha de dentro para fora: primeiro o card, depois a gaveta', async () => {
    const { user, field } = await readLunch()
    expect(field).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
    expect(fieldOrNull()).toHaveValue(PHRASE)
    await user.keyboard('{Escape}')
    expect(fieldOrNull()).not.toBeInTheDocument()
    expect(dockNav()).toBeInTheDocument()
  })

  it('um toque fora fecha a gaveta; no card e no campo, não', async () => {
    const { region, field } = await readLunch()
    fireEvent.pointerDown(region)
    fireEvent.pointerDown(field)
    expect(fieldOrNull()).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
    fireEvent.pointerDown(document.body)
    expect(fieldOrNull()).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Entendi assim' })).not.toBeInTheDocument()
    expect(dockNav()).toBeInTheDocument()
  })

  it('mudar de página fecha a gaveta, mesmo sem toque (como o voltar do navegador)', async () => {
    await openDrawer()
    // O clique sem pointerdown: só a troca de página conta.
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Finanças' })).getByRole('link', { name: 'Cartões' }))
    await waitFor(() => expect(dockNav()).toBeInTheDocument())
    expect(fieldOrNull()).not.toBeInTheDocument()
  })

  it('o toque no fundo de uma janela aberta por cima (o aviso da voz) não fecha a gaveta', async () => {
    const { user } = await openDrawer()
    await user.click(screen.getByRole('button', { name: 'Falar' }))
    expect(await screen.findByRole('dialog', { name: 'Antes de falar' })).toBeInTheDocument()
    const overlay = document.querySelector('[data-slot="dialog-overlay"]')
    expect(overlay).not.toBeNull()
    fireEvent.pointerDown(overlay!)
    expect(screen.getByRole('textbox', { name: 'Lançar com uma frase', hidden: true })).toBeInTheDocument()
  })

  it('o "Continuar" do aviso da voz, aberto pela gaveta, começa a ouvir com a gaveta aberta', async () => {
    const { user } = await openDrawer()
    await user.click(screen.getByRole('button', { name: 'Falar' }))
    const notice = await screen.findByRole('dialog', { name: 'Antes de falar' })
    await user.click(within(notice).getByRole('button', { name: 'Continuar' }))
    expect(Recognition.instances).toHaveLength(1)
    expect(Recognition.instances[0].start).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('textbox', { name: 'Lançar com uma frase', hidden: true })).toBeInTheDocument()
  })

  it('mudar de página com o aviso da voz aberto fecha o aviso junto com a gaveta', async () => {
    const { user } = await openDrawer()
    await user.click(screen.getByRole('button', { name: 'Falar' }))
    await screen.findByRole('dialog', { name: 'Antes de falar' })
    const tabs = screen.getByRole('navigation', { name: 'Finanças', hidden: true })
    fireEvent.click(within(tabs).getByRole('link', { name: 'Cartões', hidden: true }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Antes de falar' })).not.toBeInTheDocument())
    expect(fieldOrNull()).not.toBeInTheDocument()
  })

  it('a leitura que falhou aparece em cima da barra, com o Tentar de novo', async () => {
    vi.mocked(api.transactions.parse).mockRejectedValueOnce(new Error('fora do ar'))
    const { user, field } = await openDrawer()
    await user.type(field, `${PHRASE}{Enter}`)
    const failure = await screen.findByRole('alert')
    expect(failure).toHaveTextContent('Não consegui ler a frase agora.')
    // Fora da pílula do campo, que é a barra de baixo.
    expect(field.closest('form')?.parentElement?.contains(failure)).toBe(false)
    await user.click(within(failure).getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
  })

  it('segurar a lente ouve: o navegador começa, aparece "ouvindo", e a frase final mostra o card', async () => {
    const lens = hold()
    const [recognition] = Recognition.instances
    expect(recognition.start).toHaveBeenCalledTimes(1)
    expect(dockNav()).not.toBeInTheDocument()
    act(() => recognition.emitStart())
    expect(screen.getByText('ouvindo', { selector: '[role="status"]' })).toBeInTheDocument()
    // Soltar a lente não para de ouvir.
    fireEvent.pointerUp(lens)
    fireEvent.click(lens, { detail: 1 })
    expect(fieldOrNull()).toBeInTheDocument()
    act(() => recognition.emitResult(PHRASE, true))
    expect(await screen.findByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: PHRASE, today: todayIso() })
  })

  it('o Esc com a gaveta aberta pelo segurar fecha a gaveta e para de ouvir, sem mandar ler', () => {
    const lens = hold()
    const [recognition] = Recognition.instances
    act(() => {
      recognition.emitStart()
      recognition.emitResult('gastei 32', false)
    })
    fireEvent.pointerUp(lens)
    fireEvent.keyDown(lens, { key: 'Escape' })
    expect(fieldOrNull()).not.toBeInTheDocument()
    expect(dockNav()).toBeInTheDocument()
    expect(recognition.abort).toHaveBeenCalled()
    act(() => recognition.emitEnd())
    expect(api.transactions.parse).not.toHaveBeenCalled()
  })

  it('o segurar recusado duas vezes mostra o microfone com a dica', async () => {
    Recognition.failStarts = 2
    const lens = hold()
    expect(screen.queryByText(VOICE_FALLBACK_HINT)).not.toBeInTheDocument()
    fireEvent.pointerUp(lens)
    expect(Recognition.instances).toHaveLength(2)
    expect(screen.getByText(VOICE_FALLBACK_HINT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Falar' })).toBeInTheDocument()
  })

  /** Abre a gaveta, escreve a frase e fecha pelo X da lente: a frase fica guardada para a próxima vez. */
  async function keepPhrase(phrase: string) {
    renderLayout(false, '/lancamentos')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Criar' }))
    await user.type(screen.getByRole('textbox', { name: 'Lançar com uma frase' }), phrase)
    await user.click(screen.getByRole('button', { name: 'Criar' }))
    expect(fieldOrNull()).not.toBeInTheDocument()
    rememberNotice('ana')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    const lens = screen.getByRole('button', { name: 'Criar' })
    fireEvent.pointerDown(lens)
    act(() => {
      vi.advanceTimersByTime(450)
    })
    return lens
  }

  it('com a frase guardada no campo, o segurar recusado duas vezes mostra a dica e o microfone', async () => {
    Recognition.failStarts = 2
    const lens = await keepPhrase('uber 18 no pix')
    fireEvent.pointerUp(lens)
    expect(screen.getByText(VOICE_FALLBACK_HINT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Falar' })).toBeInTheDocument()
    expect(fieldOrNull()).toHaveValue('uber 18 no pix')
    // Escrever tira a dica, e o botão volta a ser "Enviar".
    fireEvent.change(fieldOrNull()!, { target: { value: 'uber 18 no pix hoje' } })
    expect(screen.queryByText(VOICE_FALLBACK_HINT)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeEnabled()
  })

  it('com a frase guardada, o "Não ouvi nada" do segurar mostra o microfone, e o Enter manda a frase e tira o erro', async () => {
    const lens = await keepPhrase('uber 18 no pix')
    fireEvent.pointerUp(lens)
    const recognition = Recognition.instances.at(-1)!
    act(() => recognition.emitStart())
    act(() => recognition.emitError('no-speech'))
    expect(screen.getByRole('alert')).toHaveTextContent('Não ouvi nada. Tente de novo.')
    expect(screen.getByRole('button', { name: 'Falar' })).toBeInTheDocument()
    fireEvent.submit(fieldOrNull()!.closest('form')!)
    expect(screen.queryByText('Não ouvi nada. Tente de novo.')).not.toBeInTheDocument()
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: 'uber 18 no pix', today: expect.any(String) })
  })
})
