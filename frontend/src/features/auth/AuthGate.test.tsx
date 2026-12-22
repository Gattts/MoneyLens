import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useContext } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { APPEARANCE_STORAGE_KEY, startAppearance } from '@/lib/appearance'

import { AuthContext } from './auth-context'
import { AuthGate } from './AuthGate'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: { ...original.api, auth: { me: vi.fn(), login: vi.fn(), logout: vi.fn() } },
  }
})

function LogoutButton() {
  const auth = useContext(AuthContext)
  return <button onClick={() => void auth?.logout()}>Sair</button>
}

describe('AuthGate', () => {
  it('sair volta para a tela de login sem recarregar a página', async () => {
    vi.mocked(api.auth.me).mockResolvedValue({ username: 'ana', is_admin: false, palette: 'cobre', theme_mode: 'auto' })
    vi.mocked(api.auth.logout).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <AuthGate>
            <LogoutButton />
          </AuthGate>
        </QueryClientProvider>
      </MemoryRouter>,
    )
    await user.click(await screen.findByRole('button', { name: 'Sair' }))
    expect(await screen.findByLabelText('Usuário')).toBeInTheDocument()
    expect(api.auth.logout).toHaveBeenCalledTimes(1)
  })

  it('quando a cópia do aparelho e a conta discordam, vale a conta', async () => {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ palette: 'lente', theme_mode: 'escuro' }))
    startAppearance()
    expect(document.documentElement.dataset.palette).toBe('lente')
    vi.mocked(api.auth.me).mockResolvedValue({ username: 'ana', is_admin: false, palette: 'pb', theme_mode: 'claro' })
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <AuthGate>
            <p>Dentro do app</p>
          </AuthGate>
        </QueryClientProvider>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Dentro do app')).toBeInTheDocument()
    await waitFor(() => expect(document.documentElement.dataset.palette).toBe('pb'))
    expect(document.documentElement).not.toHaveClass('dark')
    expect(JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? 'null')).toEqual({
      palette: 'pb',
      theme_mode: 'claro',
    })
  })
})
