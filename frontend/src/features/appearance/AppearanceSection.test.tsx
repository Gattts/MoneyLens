import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api, ApiError } from '@/lib/api'
import { startAppearance } from '@/lib/appearance'
import type { Me } from '@/lib/types'

import { AppearanceSection } from './AppearanceSection'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, auth: { ...original.api.auth, saveAppearance: vi.fn() } } }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

const ME: Me = { username: 'ana', is_admin: false, palette: 'cobre', theme_mode: 'auto' }

function renderSection() {
  const user = userEvent.setup()
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <AppearanceSection />
    </QueryClientProvider>,
  )
  return { user, queryClient }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  startAppearance()
})

describe('AppearanceSection', () => {
  it('escolher Lente aplica na hora e grava na conta', async () => {
    vi.mocked(api.auth.saveAppearance).mockResolvedValue({ ...ME, palette: 'lente' })
    const { user, queryClient } = renderSection()
    await user.click(screen.getByRole('radio', { name: /Lente/ }))
    expect(document.documentElement.dataset.palette).toBe('lente')
    expect(api.auth.saveAppearance).toHaveBeenCalledWith({ palette: 'lente', theme_mode: 'auto' })
    await waitFor(() => expect(queryClient.getQueryData(['me'])).toEqual({ ...ME, palette: 'lente' }))
    expect(screen.getByRole('radio', { name: /Lente/ })).toBeChecked()
  })

  it('se a gravação falhar, volta ao que era e avisa', async () => {
    vi.mocked(api.auth.saveAppearance).mockRejectedValue(new ApiError(0, 'sem rede'))
    const { user } = renderSection()
    await user.click(screen.getByRole('radio', { name: /Preto e branco/ }))
    await waitFor(() => expect(document.documentElement.dataset.palette).toBe('cobre'))
    expect(toast.error).toHaveBeenCalledWith('Não deu para salvar a aparência. Tente de novo.')
    expect(screen.getByRole('radio', { name: /Cobre e petróleo/ })).toBeChecked()
  })

  it('Modo Escuro grava theme_mode "escuro"', async () => {
    vi.mocked(api.auth.saveAppearance).mockResolvedValue({ ...ME, theme_mode: 'escuro' })
    const { user } = renderSection()
    const mode = screen.getByRole('radiogroup', { name: 'Modo' })
    await user.click(within(mode).getByRole('radio', { name: 'Escuro' }))
    expect(api.auth.saveAppearance).toHaveBeenCalledWith({ palette: 'cobre', theme_mode: 'escuro' })
    expect(document.documentElement).toHaveClass('dark')
  })

  it('cliques seguidos: grava um de cada vez, vale o último e a tela não volta para o do meio', async () => {
    const pending: Array<(me: Me) => void> = []
    vi.mocked(api.auth.saveAppearance).mockImplementation(() => new Promise<Me>((resolve) => pending.push(resolve)))
    const { user, queryClient } = renderSection()
    await user.click(screen.getByRole('radio', { name: /Lente/ }))
    await user.click(screen.getByRole('radio', { name: /Preto e branco/ }))
    expect(api.auth.saveAppearance).toHaveBeenCalledTimes(1)
    expect(document.documentElement.dataset.palette).toBe('pb')

    pending[0]({ ...ME, palette: 'lente' })
    await waitFor(() => expect(api.auth.saveAppearance).toHaveBeenCalledTimes(2))
    expect(api.auth.saveAppearance).toHaveBeenLastCalledWith({ palette: 'pb', theme_mode: 'auto' })
    expect(document.documentElement.dataset.palette).toBe('pb')

    pending[1]({ ...ME, palette: 'pb' })
    await waitFor(() => expect(queryClient.getQueryData(['me'])).toEqual({ ...ME, palette: 'pb' }))
    expect(document.documentElement.dataset.palette).toBe('pb')
  })

  it('as opções de paleta e de modo afundam ao pressionar', () => {
    renderSection()
    const radios = screen.getAllByRole('radio')
    expect(radios.length).toBeGreaterThanOrEqual(6)
    for (const radio of radios) expect(radio.closest('label')).toHaveClass('motion-press')
  })

  it('cada miniatura desenha a própria paleta, no claro e no escuro', () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <AppearanceSection />
      </QueryClientProvider>,
    )
    for (const palette of ['cobre', 'lente', 'pb']) {
      expect(container.querySelector(`[data-palette="${palette}"]:not(.dark)`)).not.toBeNull()
      expect(container.querySelector(`.dark[data-palette="${palette}"]`)).not.toBeNull()
    }
  })
})
