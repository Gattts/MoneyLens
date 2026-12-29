import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useNow } from './useNow'

describe('useNow', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  // Sem a limpeza, cada visita à Hoje deixaria um relógio que se rearma sozinho a cada minuto, para sempre.
  it('ao sair da tela, não deixa relógio nem ouvinte para trás', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T14:25:30'))
    const added = vi.spyOn(document, 'addEventListener')
    const removed = vi.spyOn(document, 'removeEventListener')
    const { unmount } = renderHook(() => useNow())
    expect(vi.getTimerCount()).toBe(1)
    const listener = added.mock.calls.find(([type]) => type === 'visibilitychange')?.[1]
    expect(listener).toBeDefined()
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    expect(removed).toHaveBeenCalledWith('visibilitychange', listener)
  })

  it('troca quando o minuto vira, e não antes', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T14:25:30'))
    const { result } = renderHook(() => useNow())
    expect(result.current.getMinutes()).toBe(25)
    act(() => vi.advanceTimersByTime(29_000))
    expect(result.current.getMinutes()).toBe(25)
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current.getMinutes()).toBe(26)
    act(() => vi.advanceTimersByTime(60_000))
    expect(result.current.getMinutes()).toBe(27)
  })

  it('ao voltar para a aba, atualiza na hora', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T14:25:30'))
    const { result } = renderHook(() => useNow())
    vi.setSystemTime(new Date('2026-12-26T14:31:10')) // a aba dormiu: nenhum timer correu
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current.getMinutes()).toBe(31)
  })
})
