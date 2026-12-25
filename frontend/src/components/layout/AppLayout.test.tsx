import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { AuthContext } from '@/features/auth/auth-context'
import { api } from '@/lib/api'
import { todayIso } from '@/lib/dates'

import { AppLayout } from './AppLayout'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      alerts: { list: vi.fn(), read: vi.fn() },
      notices: { list: vi.fn(), read: vi.fn(), close: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn() },
      goals: { ...original.api.goals, list: vi.fn() },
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

async function openMore() {
  await userEvent.click(screen.getByRole('button', { name: 'Mais' }))
  return screen.getByRole('dialog', { name: 'Tudo no MoneyLens' })
}

describe('AppLayout', () => {
  it('a barra tem Início, Lançamentos, Cartões, Metas e Mais', () => {
    renderLayout(false)
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    for (const name of ['Início', 'Lançamentos', 'Cartões', 'Metas'])
      expect(within(dock).getByRole('link', { name })).toBeInTheDocument()
    expect(within(dock).getByRole('button', { name: 'Mais' })).toBeInTheDocument()
  })

  it('o Mais lista o resto, e Usuários só aparece para administrador', async () => {
    renderLayout(false)
    const sheet = await openMore()
    for (const name of ['Fixas', 'Importar', 'Tetos', 'Categorias', 'Previsão', 'Balanço anual', 'Configurações'])
      expect(within(sheet).getByRole('link', { name })).toBeInTheDocument()
    expect(within(sheet).queryByRole('link', { name: 'Usuários' })).not.toBeInTheDocument()
  })

  it('administrador vê Usuários no Mais', async () => {
    renderLayout(true)
    const sheet = await openMore()
    expect(within(sheet).getByRole('link', { name: 'Usuários' })).toHaveAttribute('href', '/usuarios')
  })

  it('com o Mais aberto, a barra fica fora do alcance', async () => {
    renderLayout(false)
    await openMore()
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument()
  })

  it('o Esc no Mais fecha a folha e devolve o foco ao botão Mais', async () => {
    renderLayout(false)
    await openMore()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Tudo no MoneyLens' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mais' })).toHaveFocus()
  })

  it('escolher um item do Mais fecha a folha', async () => {
    renderLayout(false, '/')
    const sheet = await openMore()
    await userEvent.click(within(sheet).getByRole('link', { name: 'Fixas' }))
    expect(screen.queryByRole('dialog', { name: 'Tudo no MoneyLens' })).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveAttribute('data-route', '/fixas')
  })

  it('o Mais fica ativo numa página que mora nele, inclusive numa subpágina', () => {
    renderLayout(false, '/faturas/7')
    const more = within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('button', { name: 'Mais' })
    expect(more).toHaveAttribute('data-active', 'true')
  })

  it.each([
    ['/', true],
    ['/lancamentos', true],
    ['/tetos', true],
    ['/fixas', false],
    ['/anual', false],
  ])('pílula do mês em %s: %s', (path, shown) => {
    renderLayout(false, path)
    const pill = screen.queryByRole('group', { name: 'Escolher mês' })
    if (shown) expect(pill).toBeInTheDocument()
    else expect(pill).not.toBeInTheDocument()
  })

  it('o mês acompanha só as páginas com mês', async () => {
    renderLayout(false, '/lancamentos?mes=2026-10')
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(dock).getByRole('link', { name: 'Início' })).toHaveAttribute('href', '/?mes=2026-10')
    expect(within(dock).getByRole('link', { name: 'Cartões' })).toHaveAttribute('href', '/cartoes')
    const sheet = await openMore()
    expect(within(sheet).getByRole('link', { name: 'Tetos' })).toHaveAttribute('href', '/tetos?mes=2026-10')
    expect(within(sheet).getByRole('link', { name: 'Fixas' })).toHaveAttribute('href', '/fixas')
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

  it('a marca do app é MoneyLens', () => {
    renderLayout(false)
    expect(screen.getAllByText('MoneyLens').length).toBeGreaterThan(0)
    expect(screen.queryByText('Financeiro')).not.toBeInTheDocument()
  })

  it('os itens da barra e do Mais afundam ao pressionar', async () => {
    renderLayout(false)
    const dock = screen.getByRole('navigation', { name: 'Principal' })
    for (const link of within(dock).getAllByRole('link')) expect(link).toHaveClass('motion-press')
    expect(within(dock).getByRole('button', { name: 'Mais' })).toHaveClass('motion-press')
    const sheet = await openMore()
    for (const link of within(sheet).getAllByRole('link')) expect(link).toHaveClass('motion-press')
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
                <Route path="/" element={<p>Página Início</p>} />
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
    await userEvent.click(within(dock).getByRole('link', { name: /Início/ }))
    const next = (await screen.findByText('Página Início')).closest('[data-page]')
    expect(next).not.toBeNull()
    expect(next).not.toBe(block)
  })
})
