/*
 * Peças das capas. Nada de Math.random na pintura: tudo que se repete (estrelas, árvores, flocos, tempos) sai de
 * seeded, e a capa sai igual em toda visita.
 */

/** Números de 0 (incluído) a 1, sempre na mesma ordem para a mesma semente (o mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const tenth = (value: number) => Math.round(value * 10) / 10

/** Pontos espalhados numa área, com raio de 0,8 a 1,7, como as estrelas do script das maquetes. */
export function scatter(
  seed: number,
  count: number,
  area: { x: [number, number]; y: [number, number] },
): { x: number; y: number; r: number }[] {
  const next = seeded(seed)
  const between = ([min, max]: [number, number]) => tenth(min + next() * (max - min))
  return Array.from({ length: count }, () => ({ x: between(area.x), y: between(area.y), r: between([0.8, 1.7]) }))
}

/** Uma casa decimal, sem o ",0" no fim (o f() do script das maquetes). */
const f = (value: number) => value.toFixed(1).replace(/\.?0+$/, '')

/** Os pontos do pinheiro de três andares do script das maquetes: pé em (x, y), altura h e largura w. */
function pinePoints(x: number, y: number, h: number, w: number): [number, number][] {
  return [
    [x, y - h],
    [x + w * 0.22, y - h * 0.66],
    [x + w * 0.12, y - h * 0.66],
    [x + w * 0.36, y - h * 0.33],
    [x + w * 0.22, y - h * 0.33],
    [x + w * 0.5, y],
    [x - w * 0.5, y],
    [x - w * 0.22, y - h * 0.33],
    [x - w * 0.36, y - h * 0.33],
    [x - w * 0.12, y - h * 0.66],
    [x - w * 0.22, y - h * 0.66],
  ]
}

/** Um polígono fechado, com as coordenadas em uma casa decimal (o path() do script das maquetes). */
export function polygonPath(points: [number, number][]): string {
  return 'M' + points.map(([px, py]) => `${f(px)} ${f(py)}`).join(' L') + ' Z'
}

/** O pinheiro de três andares do script das maquetes: pé em (x, y), altura h e largura w. */
export function pinePath(x: number, y: number, h: number, w: number): string {
  return polygonPath(pinePoints(x, y, h, w))
}

/** O mesmo pinheiro refletido na água, com a linha da água em y = water. */
export function pineMirrorPath(x: number, y: number, h: number, w: number, water: number): string {
  return polygonPath(pinePoints(x, y, h, w).map(([px, py]) => [px, 2 * water - py]))
}

/** A neve em cima de cada andar do pinheiro: um chapéu no topo e uma faixa em cada degrau (snow_bands do script). */
export function snowBandsPath(x: number, y: number, h: number, w: number): string {
  const bands = [
    polygonPath([
      [x, y - h],
      [x + w * 0.13, y - h * 0.8],
      [x - w * 0.13, y - h * 0.8],
    ]),
  ]
  for (const [top, half] of [
    [0.66, 0.12],
    [0.33, 0.22],
  ]) {
    const ty = y - h * top
    bands.push(
      polygonPath([
        [x - w * half, ty],
        [x + w * half, ty],
        [x + w * (half + 0.07), ty + h * 0.08],
        [x - w * (half + 0.07), ty + h * 0.08],
      ]),
    )
  }
  return bands.join(' ')
}
