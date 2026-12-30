import { afterEach, describe, expect, it, vi } from 'vitest'

import { isCoarsePointer } from './pointer'

describe('isCoarsePointer', () => {
  const original = window.matchMedia
  afterEach(() => {
    window.matchMedia = original
    vi.restoreAllMocks()
  })

  it('é a tela de toque do aparelho', () => {
    const query = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    expect(isCoarsePointer()).toBe(true)
    expect(query).toHaveBeenCalledWith('(pointer: coarse)')
  })

  it('com mouse, não é', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList)
    expect(isCoarsePointer()).toBe(false)
  })

  it('sem matchMedia, não é', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    expect(isCoarsePointer()).toBe(false)
  })
})
