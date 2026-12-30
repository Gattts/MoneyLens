import { describe, expect, it } from 'vitest'

import { FAN_LAYOUTS, FAN_SHORTCUTS, fanPoints, fanShiftX } from './fan-geometry'

describe('fanPoints', () => {
  it('computador: o primeiro atalho fica no alto à esquerda e o último desce pela direita', () => {
    const points = fanPoints(4, 'computador')
    expect(points[0].x).toBeCloseTo(-73.5, 0)
    expect(points[0].y).toBeCloseTo(-61.7, 0)
    expect(points[3].x).toBeCloseTo(86.3, 0)
    expect(points[3].y).toBeCloseTo(-42.1, 0)
  })

  it('celular: vai da esquerda até o alto, sempre acima da lente', () => {
    const points = fanPoints(4, 'celular')
    expect(points[0].x).toBeCloseTo(-103.5, 0)
    expect(points[0].y).toBeCloseTo(-64.6, 0)
    expect(points[3].x).toBeCloseTo(23.3, 0)
    expect(points[3].y).toBeCloseTo(-119.8, 0)
    for (const point of points) expect(point.y).toBeLessThan(0)
  })

  it('computador com o 5º atalho: o círculo cresce, o primeiro fica no mesmo ângulo e o último não desce da lente', () => {
    const points = fanPoints(5, 'computador')
    for (const { x, y } of points) expect(Math.hypot(x, y)).toBeCloseTo(FAN_LAYOUTS.computadorCinco.radius, 5)
    expect(points[0].x).toBeCloseTo(-88.9, 0)
    expect(points[0].y).toBeCloseTo(-74.6, 0)
    expect(points[4].x).toBeCloseTo(116, 0)
    expect(points[4].y).toBeCloseTo(0, 5)
  })

  it('todos os atalhos ficam no círculo do raio do layout', () => {
    for (const layout of ['computador', 'celular'] as const)
      for (const { x, y } of fanPoints(4, layout)) expect(Math.hypot(x, y)).toBeCloseTo(FAN_LAYOUTS[layout].radius, 5)
  })
})

describe('FAN_SHORTCUTS', () => {
  it('são Lançamento, Fixa, Fatura e Meta, nessa ordem', () => {
    expect(FAN_SHORTCUTS.map(({ id, label }) => [id, label])).toEqual([
      ['lancamento', 'Lançamento'],
      ['fixa', 'Fixa'],
      ['fatura', 'Importar'],
      ['meta', 'Meta'],
    ])
  })
})

describe('fanShiftX', () => {
  const mobile = fanPoints(4, 'celular')

  it('não mexe no leque quando o atalho da ponta já cabe na tela', () => {
    expect(fanShiftX(300, 390, mobile)).toBe(0)
  })

  it('desliza o leque para a esquerda o bastante para a ponta ficar a 8px da borda', () => {
    // Meta: 23,3px à direita do centro da lente, mais metade do círculo de 44px.
    expect(fanShiftX(345, 390, mobile)).toBeCloseTo(-(345 + 23.3 + 22 - (390 - 8)), 1)
    expect(fanShiftX(330, 360, mobile)).toBeCloseTo(-(330 + 23.3 + 22 - (360 - 8)), 1)
  })
})
