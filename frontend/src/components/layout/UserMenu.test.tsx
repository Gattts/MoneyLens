import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { AuthContext } from '@/features/auth/auth-context'

import { UserMenu } from './UserMenu'

function renderMenu(isAdmin: boolean, logout = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AuthContext.Provider
          value={{ user: { username: 'ana', is_admin: isAdmin, palette: 'cobre', theme_mode: 'auto' }, logout }}
        >
          <UserMenu />
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return logout
}

describe('UserMenu', () => {
  it('o avatar mostra a inicial maiúscula e o menu traz o nome, Configurações e o tema', async () => {
    renderMenu(false)
    const trigger = screen.getByRole('button', { name: 'Menu da conta' })
    expect(trigger).toHaveTextContent('A')
    await userEvent.click(trigger)
    const menu = screen.getByRole('menu')
    expect(menu).toHaveTextContent('ana')
    expect(screen.getByRole('menuitem', { name: 'Configurações' })).toHaveAttribute('href', '/configuracoes')
    expect(screen.getByRole('menuitem', { name: 'Usar tema escuro' })).toBeInTheDocument()
  })

  it('o menu traz Categorias antes de Configurações', async () => {
    renderMenu(false)
    await userEvent.click(screen.getByRole('button', { name: 'Menu da conta' }))
    expect(screen.getByRole('menuitem', { name: 'Categorias' })).toHaveAttribute('href', '/categorias')
    const names = screen.getAllByRole('menuitem').map((item) => item.textContent?.trim())
    expect(names.indexOf('Categorias')).toBeGreaterThanOrEqual(0)
    expect(names.indexOf('Categorias')).toBeLessThan(names.indexOf('Configurações'))
  })

  it('Usuários só aparece para administrador', async () => {
    renderMenu(false)
    await userEvent.click(screen.getByRole('button', { name: 'Menu da conta' }))
    expect(screen.queryByRole('menuitem', { name: 'Usuários' })).not.toBeInTheDocument()
  })

  it('administrador vê Usuários', async () => {
    renderMenu(true)
    await userEvent.click(screen.getByRole('button', { name: 'Menu da conta' }))
    expect(screen.getByRole('menuitem', { name: 'Usuários' })).toHaveAttribute('href', '/usuarios')
  })

  it('Sair encerra a sessão', async () => {
    const logout = renderMenu(false)
    await userEvent.click(screen.getByRole('button', { name: 'Menu da conta' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sair' }))
    expect(logout).toHaveBeenCalledTimes(1)
  })
})
