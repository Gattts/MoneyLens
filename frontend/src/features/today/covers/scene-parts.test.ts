import { describe, expect, it } from 'vitest'

import { pinePath, scatter, seeded } from './scene-parts'

const take = (next: () => number, count = 6) => Array.from({ length: count }, () => next())

describe('seeded', () => {
  it('a mesma semente dá a mesma sequência, e outra semente dá outra', () => {
    const first = take(seeded(11))
    expect(take(seeded(11))).toEqual(first)
    expect(take(seeded(12))).not.toEqual(first)
    for (const value of first) {
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })

  it('é o mulberry32: os primeiros números batem com a conta feita à parte', () => {
    expect(take(seeded(1), 3)).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522])
    expect(take(seeded(11), 3)).toEqual([0.5115870486479253, 0.5299464082345366, 0.6081185641232878])
  })
})

describe('scatter', () => {
  it('scatter fica dentro da área', () => {
    const area = { x: [40, 980] as [number, number], y: [10, 260] as [number, number] }
    const points = scatter(5, 60, area)
    expect(points).toHaveLength(60)
    for (const { x, y, r } of points) {
      expect(x).toBeGreaterThanOrEqual(40)
      expect(x).toBeLessThanOrEqual(980)
      expect(y).toBeGreaterThanOrEqual(10)
      expect(y).toBeLessThanOrEqual(260)
      expect(r).toBeGreaterThanOrEqual(0.8)
      expect(r).toBeLessThanOrEqual(1.7)
    }
    expect(scatter(5, 60, area)).toEqual(points)
    expect(scatter(6, 60, area)).not.toEqual(points)
  })
})

describe('pinePath', () => {
  it('o pinheiro sai igual ao do script das maquetes', () => {
    expect(pinePath(100, 452, 60, 25.2)).toBe(
      'M100 392 L105.5 412.4 L103 412.4 L109.1 432.2 L105.5 432.2 L112.6 452 L87.4 452 L94.5 432.2 L90.9 432.2 L97 412.4 L94.5 412.4 Z',
    )
    expect(pinePath(-12, 446.5, 46, 19.32)).toBe(
      'M-12 400.5 L-7.7 416.1 L-9.7 416.1 L-5 431.3 L-7.7 431.3 L-2.3 446.5 L-21.7 446.5 L-16.3 431.3 L-19 431.3 L-14.3 416.1 L-16.3 416.1 Z',
    )
  })
})
