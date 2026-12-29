import { describe, expect, it } from 'vitest'

import { pineMirrorPath, pinePath, scatter, seeded, snowBandsPath } from './scene-parts'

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

  it('scatter arredonda x, y e r para uma casa decimal, como o script das maquetes', () => {
    const tenths = (value: number) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-9
    for (const { x, y, r } of scatter(5, 60, { x: [40, 980], y: [10, 260] })) {
      expect([x, y, r].every(tenths), `${x} ${y} ${r}`).toBe(true)
    }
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

describe('pineMirrorPath', () => {
  it('o reflexo do pinheiro na água sai igual ao do script das maquetes', () => {
    expect(pineMirrorPath(100, 452, 48, 21.12, 452)).toBe(
      'M100 500 L104.6 483.7 L102.5 483.7 L107.6 467.8 L104.6 467.8 L110.6 452 L89.4 452 L95.4 467.8 L92.4 467.8 L97.5 483.7 L95.4 483.7 Z',
    )
    expect(pineMirrorPath(-6.5, 452, 26.4, 13.2, 452)).toBe(
      'M-6.5 478.4 L-3.6 469.4 L-4.9 469.4 L-1.7 460.7 L-3.6 460.7 L0.1 452 L-13.1 452 L-9.4 460.7 L-11.3 460.7 L-8.1 469.4 L-9.4 469.4 Z',
    )
  })
})

describe('snowBandsPath', () => {
  it('a neve nos andares do pinheiro sai igual à do script das maquetes', () => {
    expect(snowBandsPath(470, 448, 34, 15)).toBe(
      'M470 414 L471.9 420.8 L468.1 420.8 Z M468.2 425.6 L471.8 425.6 L472.9 428.3 L467.1 428.3 Z M466.7 436.8 L473.3 436.8 L474.4 439.5 L465.6 439.5 Z',
    )
    expect(snowBandsPath(982, 606, 150, 60)).toBe(
      'M982 456 L989.8 486 L974.2 486 Z M974.8 507 L989.2 507 L993.4 519 L970.6 519 Z M968.8 556.5 L995.2 556.5 L999.4 568.5 L964.6 568.5 Z',
    )
  })
})
