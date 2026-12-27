import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useNow } from './useNow'

describe('useNow', () => {
  afterEach(() => vi.useRealTimers())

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
