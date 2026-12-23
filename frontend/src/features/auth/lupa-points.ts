export interface Point {
  x: number
  y: number
}

/*
 * A lupa do LensMark (components/brand.tsx), no quadro de 24: aro de centro (10,5; 10,5) e raio 6,5; brilho, o arco
 * de raio 3,2 entre (7,6; 9,2) e (9,5; 7,1), cujo centro e ângulos saem do caminho "M7.6 9.2a3.2 3.2 0 0 1 1.9-2.1";
 * cabo de (15,4; 15,4) até (20; 20).
 */
const RING = { x: 10.5, y: 10.5, r: 6.5 }
const GLINT = { x: 10.678, y: 10.0753, r: 3.2, from: -2.8645, to: -1.9479 }
const HANDLE_TIP = { x: 20, y: 20 }

/**
 * Pontos sobre a lupa da marca, escalada de 24 para `size`: o aro, o brilho e o cabo, cada traço com três fileiras
 * de pontos, a `spacing` uma da outra e entre os pontos de cada fileira. Sempre os mesmos pontos, na mesma ordem.
 */
export function lupaPoints(size: number, spacing: number): Point[] {
  const scale = size / 24
  const rows = [-spacing, 0, spacing]
  const points: Point[] = []

  const ring = { x: RING.x * scale, y: RING.y * scale, r: RING.r * scale }
  for (const offset of rows) {
    const radius = ring.r + offset
    const count = Math.round((2 * Math.PI * radius) / spacing)
    for (let index = 0; index < count; index++) {
      const angle = (index / count) * 2 * Math.PI
      points.push({ x: ring.x + radius * Math.cos(angle), y: ring.y + radius * Math.sin(angle) })
    }
  }

  const glint = { x: GLINT.x * scale, y: GLINT.y * scale, r: GLINT.r * scale }
  for (const offset of rows) {
    const radius = glint.r + offset
    const steps = Math.max(1, Math.round(((GLINT.to - GLINT.from) * radius) / spacing))
    for (let index = 0; index <= steps; index++) {
      const angle = GLINT.from + ((GLINT.to - GLINT.from) * index) / steps
      points.push({ x: glint.x + radius * Math.cos(angle), y: glint.y + radius * Math.sin(angle) })
    }
  }

  // O cabo vai da ponta para o aro e para antes da fileira de fora do aro, para os pontos não encavalarem.
  const tip = { x: HANDLE_TIP.x * scale, y: HANDLE_TIP.y * scale }
  const length = Math.hypot(tip.x - ring.x, tip.y - ring.y)
  const along = { x: (ring.x - tip.x) / length, y: (ring.y - tip.y) / length }
  const across = { x: -along.y, y: along.x }
  const clear = ring.r + 2 * spacing
  for (const offset of rows) {
    for (let index = 0; ; index++) {
      const x = tip.x + along.x * index * spacing + across.x * offset
      const y = tip.y + along.y * index * spacing + across.y * offset
      if (Math.hypot(x - ring.x, y - ring.y) < clear) break
      points.push({ x, y })
    }
  }

  return points
}
