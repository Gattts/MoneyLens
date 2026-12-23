import { describe, expect, it } from 'vitest'

import { lupaPoints } from './lupa-points'

const near = (point: { x: number; y: number }, x: number, y: number, distance: number) =>
  Math.hypot(point.x - x, point.y - y) <= distance

describe('lupaPoints', () => {
  it('a lupa de pontos fica dentro do quadro e desenha aro e cabo', () => {
    const points = lupaPoints(240, 6)
    expect(points.length).toBeGreaterThan(150)
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(0)
      expect(point.x).toBeLessThanOrEqual(240)
      expect(point.y).toBeGreaterThanOrEqual(0)
      expect(point.y).toBeLessThanOrEqual(240)
    }
    // O aro do LensMark (centro 10,5 e raio 6,5 no quadro de 24) vezes 10, e a ponta do cabo (20, 20) vezes 10.
    const onRing = points.filter((point) => Math.abs(Math.hypot(point.x - 105, point.y - 105) - 65) < 1)
    expect(onRing.length).toBeGreaterThan(50)
    expect(points.some((point) => near(point, 200, 200, 3))).toBe(true)
  })

  it('o aro tem três fileiras de pontos, espaçadas de spacing', () => {
    const points = lupaPoints(240, 6)
    for (const radius of [59, 65, 71]) {
      const row = points.filter((point) => Math.abs(Math.hypot(point.x - 105, point.y - 105) - radius) < 0.5)
      // Uma volta inteira, com um ponto a cada ~6 px.
      expect(row.length).toBeGreaterThan(Math.floor((2 * Math.PI * radius) / 6) - 2)
    }
  })

  it('tem o brilho por dentro do aro, que diferencia a lupa do ícone de busca', () => {
    const points = lupaPoints(240, 6)
    // O brilho do LensMark é um arco curto entre (7,6; 9,2) e (9,5; 7,1), por dentro do aro: vezes 10.
    expect(points.some((point) => near(point, 76, 92, 3))).toBe(true)
    expect(points.some((point) => near(point, 95, 71, 3))).toBe(true)
  })

  it('o cabo começa fora do aro, sem pontos encavalados', () => {
    const points = lupaPoints(240, 6)
    let closest = Infinity
    for (const [index, point] of points.entries()) {
      for (const other of points.slice(index + 1)) {
        closest = Math.min(closest, Math.hypot(point.x - other.x, point.y - other.y))
      }
    }
    expect(closest).toBeGreaterThan(3)
  })

  it('escala com o tamanho', () => {
    const points = lupaPoints(120, 4)
    for (const point of points) {
      expect(point.x).toBeLessThanOrEqual(120)
      expect(point.y).toBeLessThanOrEqual(120)
    }
    expect(points.some((point) => near(point, 100, 100, 2))).toBe(true)
  })

  it('é determinística', () => {
    expect(lupaPoints(240, 6)).toEqual(lupaPoints(240, 6))
  })
})
