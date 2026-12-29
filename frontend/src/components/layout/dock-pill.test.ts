import { describe, expect, it } from 'vitest'

import { pillTarget } from './dock-pill'

const items = [
  { width: 44, labelWidth: 0, labelFullWidth: 40 }, // Hoje, fechado
  { width: 112, labelWidth: 64, labelFullWidth: 64 }, // Finanças, aberto
  { width: 44, labelWidth: 0, labelFullWidth: 44 }, // Metas, fechado
]

describe('pillTarget', () => {
  it('vai até o item aceso, com a largura que ele terá aberto', () => {
    expect(pillTarget(items, 1, 4, 8)).toEqual({ x: 56, width: 112 })
    expect(pillTarget(items, 0, 4, 8)).toEqual({ x: 8, width: 84 })
    expect(pillTarget(items, 2, 4, 8)).toEqual({ x: 108, width: 88 }) // 8 + (44 + 4) + (48 + 4): Finanças fecha
  })

  it('no meio de uma troca, conta pelo fim dela', () => {
    const midway = [{ ...items[0], width: 64, labelWidth: 20 }, { ...items[1], width: 80, labelWidth: 32 }, items[2]]
    expect(pillTarget(midway, 0, 4, 8)).toEqual(pillTarget(items, 0, 4, 8))
    expect(pillTarget(midway, 2, 4, 8)).toEqual(pillTarget(items, 2, 4, 8))
  })

  it('sem item aceso, não há pílula', () => expect(pillTarget(items, -1, 4, 8)).toBeNull())

  it('um item aceso que não existe também não tem pílula', () => expect(pillTarget(items, 3, 4, 8)).toBeNull())
})
