import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import type { Transaction } from '@/lib/types'

import { useConfirmFixa } from './useConfirmFixa'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, recurring: { ...original.api.recurring, confirm: vi.fn() } } }
})

const RENT = { ruleId: 7, name: 'Aluguel', scheduled: '2026-11-20' }

function setup() {
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return { ...renderHook(() => useConfirmFixa(), { wrapper }), invalidate }
}

describe('useConfirmFixa', () => {
  beforeEach(() => {
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockResolvedValue({} as Transaction)
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
  })

  it('confirma com a data escolhida no mês da agenda', async () => {
    const { result, invalidate } = setup()
    await act(() => result.current.confirm(RENT, '2026-11-21'))
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(7, { month: '2026-11', date: '2026-11-21' })
    expect(toast.success).toHaveBeenCalledWith('“Aluguel” confirmada.')
    expect(invalidate).toHaveBeenCalled()
  })

  it('sem data, confirma só com o mês', async () => {
    const { result } = setup()
    await act(() => result.current.confirm({ ...RENT, scheduled: '2026-12-01' }))
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(7, { month: '2026-12' })
  })

  it('no erro, o toast leva a mensagem', async () => {
    vi.mocked(api.recurring.confirm).mockRejectedValueOnce(new Error('Essa fixa já foi confirmada neste mês.'))
    const { result } = setup()
    await act(() => result.current.confirm(RENT))
    expect(toast.error).toHaveBeenCalledWith('Essa fixa já foi confirmada neste mês.')
    expect(toast.success).not.toHaveBeenCalled()
    vi.mocked(api.recurring.confirm).mockRejectedValueOnce('sem rede')
    await act(() => result.current.confirm(RENT))
    expect(toast.error).toHaveBeenLastCalledWith('Não foi possível confirmar.')
  })

  it('dois cliques juntos confirmam uma vez', async () => {
    let finish: (value: Transaction) => void = () => {}
    vi.mocked(api.recurring.confirm).mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    const { result } = setup()
    let first: Promise<void> = Promise.resolve()
    act(() => {
      first = result.current.confirm(RENT)
      void result.current.confirm(RENT)
    })
    expect(result.current.pending).toBe(true)
    await act(async () => {
      finish({} as Transaction)
      await first
    })
    expect(api.recurring.confirm).toHaveBeenCalledOnce()
    expect(result.current.pending).toBe(false)
  })
})
