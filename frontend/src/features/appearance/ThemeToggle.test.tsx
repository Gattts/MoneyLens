import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setAppearance, startAppearance } from '@/lib/appearance'

import { ThemeToggle } from './ThemeToggle'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, auth: { ...original.api.auth, saveAppearance: vi.fn() } } }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

function device(dark: boolean) {
  vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches: dark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as MediaQueryList)
}

function renderToggle() {
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeToggle />
    </QueryClientProvider>,
  )
  return { user }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ThemeToggle', () => {
  it('no Automático com o aparelho escuro, o botão oferece o claro e grava "claro"', async () => {
    device(true)
    startAppearance()
    vi.mocked(api.auth.saveAppearance).mockResolvedValue({
      username: 'ana',
      is_admin: false,
      palette: 'cobre',
      theme_mode: 'claro',
    })
    const { user } = renderToggle()
    await user.click(screen.getByRole('button', { name: 'Usar tema claro' }))
    expect(api.auth.saveAppearance).toHaveBeenCalledWith({ palette: 'cobre', theme_mode: 'claro' })
    expect(document.documentElement).not.toHaveClass('dark')
    expect(await screen.findByRole('button', { name: 'Usar tema escuro' })).toBeInTheDocument()
  })

  it('no Claro, oferece o escuro e mantém a paleta escolhida', async () => {
    device(false)
    startAppearance()
    setAppearance({ palette: 'lente', theme_mode: 'claro' })
    vi.mocked(api.auth.saveAppearance).mockResolvedValue({
      username: 'ana',
      is_admin: false,
      palette: 'lente',
      theme_mode: 'escuro',
    })
    const { user } = renderToggle()
    await user.click(screen.getByRole('button', { name: 'Usar tema escuro' }))
    expect(api.auth.saveAppearance).toHaveBeenCalledWith({ palette: 'lente', theme_mode: 'escuro' })
  })

  it('a lua e o sol ficam no botão e só um aparece, para cruzarem na troca', () => {
    device(false)
    startAppearance()
    setAppearance({ palette: 'cobre', theme_mode: 'claro' })
    renderToggle()
    const button = screen.getByRole('button', { name: 'Usar tema escuro' })
    expect(button.querySelectorAll('svg')).toHaveLength(2)
    expect(button.querySelector('[data-shown="true"]')).toHaveClass('lucide-moon')
    expect(button.querySelector('[data-shown="false"]')).toHaveClass('lucide-sun')
  })
})
