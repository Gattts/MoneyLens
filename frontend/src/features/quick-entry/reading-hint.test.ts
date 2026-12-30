import { afterEach, describe, expect, it, vi } from 'vitest'

import { HINT_READINGS, READING_HINT_KEY, takeReadingHint } from './reading-hint'

describe('a dica das primeiras leituras', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('vale para as 3 primeiras leituras de cada conta', () => {
    expect(HINT_READINGS).toBe(3)
    expect(READING_HINT_KEY).toBe('moneylens:entendi-dica')
    expect([takeReadingHint('ana'), takeReadingHint('ana'), takeReadingHint('ana')]).toEqual([true, true, true])
    expect(takeReadingHint('ana')).toBe(false)
    expect(takeReadingHint('ana')).toBe(false)
    // Outra conta no mesmo navegador começa do zero.
    expect(takeReadingHint('bia')).toBe(true)
    expect(JSON.parse(localStorage.getItem(READING_HINT_KEY)!)).toEqual({ ana: 3, bia: 1 })
  })

  it.each(['1', '{', '[]', 'null', '{"ana": "duas"}', '{"ana": -4}'])(
    'o guardado %j, de outro formato, vale como nenhuma leitura',
    (stored) => {
      localStorage.setItem(READING_HINT_KEY, stored)
      expect(takeReadingHint('ana')).toBe(true)
      expect(JSON.parse(localStorage.getItem(READING_HINT_KEY)!)).toMatchObject({ ana: 1 })
    },
  )

  it('com o armazenamento quebrado, a dica aparece e nada quebra', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('sem espaço')
    })
    expect(takeReadingHint('ana')).toBe(true)
  })
})
