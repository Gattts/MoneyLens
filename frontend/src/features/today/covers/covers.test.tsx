import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

import { render } from '@testing-library/react'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'

import { CobreScene } from './CobreScene'
import { LenteScene } from './LenteScene'
import { PbScene } from './PbScene'

// O caminho vai numa variável: com o texto direto no new URL(...), o Vite troca o endereço pelo do servidor.
const readProjectFile = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
// Sem os comentários: um exemplo de regra num comentário não é regra.
const CSS = readProjectFile('./covers.css').replace(/\/\*[\s\S]*?\*\//g, '')

const SCENES = [
  ['cobre-dia', CobreScene, false],
  ['cobre-noite', CobreScene, true],
  ['lente-dia', LenteScene, false],
  ['lente-noite', LenteScene, true],
  ['pb-dia', PbScene, false],
  ['pb-noite', PbScene, true],
] as const

/** Os elementos animados de uma cena, já renderizada. */
function animated(Scene: (typeof SCENES)[number][1], night: boolean): HTMLElement[] {
  const { container, unmount } = render(createElement(Scene, { night }))
  const nodes = [...container.querySelectorAll<HTMLElement>('[data-anim]')]
  unmount()
  return nodes
}

const seconds = (value: string) => (value.endsWith('ms') ? Number.parseFloat(value) / 1000 : Number.parseFloat(value))

// Quais data-anim mexem na transparência: a regra de cada um aponta para uma @keyframes do covers.css (o Prettier
// fecha cada @keyframes com "}" no começo da linha).
const KEYFRAMES = new Map(
  [...CSS.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?)\n\}/g)].map(([, name, body]) => [name, body]),
)
const FADES = new Set(
  [...CSS.matchAll(/\[data-anim='([\w-]+)'\] \{\s*animation: ([\w-]+)/g)]
    .filter(([, , frames]) => /\bopacity\s*:/.test(KEYFRAMES.get(frames) ?? ''))
    .map(([, name]) => name),
)

/** A raposa e o trenó (regra 3 do desenho): o grupo fica em translate(x y), com x de 440 a 620 e y a partir de 455. */
function expectNearTheMiddle(container: HTMLElement, part: string) {
  const group = container.querySelector(`[data-part='${part}']`)
  expect(group).not.toBeNull()
  const place = /^translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)$/.exec(group!.getAttribute('transform') ?? '')
  expect(place).not.toBeNull()
  const [x, y] = [Number(place![1]), Number(place![2])]
  expect(x).toBeGreaterThanOrEqual(440)
  expect(x).toBeLessThanOrEqual(620)
  expect(y).toBeGreaterThanOrEqual(455)
}

/** A lua e o sol (regra 2 do desenho): centro com x de 520 a 580 e y de 90 a 200, raio até 20 e halo até 60. */
function expectSkyLightInPlace(container: HTMLElement) {
  const light = container.querySelector("[data-part='sky-light']")
  expect(light).not.toBeNull()
  const place = /^translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)$/.exec(light!.getAttribute('transform') ?? '')
  expect(place).not.toBeNull()
  const [x, y] = [Number(place![1]), Number(place![2])]
  expect(x).toBeGreaterThanOrEqual(520)
  expect(x).toBeLessThanOrEqual(580)
  expect(y).toBeGreaterThanOrEqual(90)
  expect(y).toBeLessThanOrEqual(200)
  const circles = [...light!.querySelectorAll('circle')]
  expect(circles.length).toBeGreaterThan(0)
  // Os círculos ficam no centro do grupo: o translate é o centro da lua.
  for (const circle of circles)
    expect([circle.getAttribute('cx') ?? '0', circle.getAttribute('cy') ?? '0']).toEqual(['0', '0'])
  const radii = circles.map((circle) => Number(circle.getAttribute('r')))
  expect(Math.min(...radii)).toBeLessThanOrEqual(20)
  expect(Math.max(...radii)).toBeLessThanOrEqual(60)
}

describe('capas', () => {
  it.each(SCENES)('cada cena tem no máximo 80 elementos animados: %s', (_name, Scene, night) => {
    expect(animated(Scene, night).length).toBeLessThanOrEqual(80)
  })

  it('os nomes de data-anim das cenas e do covers.css batem', () => {
    const inScenes = new Set(
      SCENES.flatMap(([, Scene, night]) => animated(Scene, night).map((node) => node.dataset.anim)),
    )
    const inCss = new Set([...CSS.matchAll(/\[data-anim='([\w-]+)'\]/g)].map(([, name]) => name))
    expect([...inScenes].sort()).toEqual([...inCss].sort())
  })

  // Uma --cv-* que falta no bloco da cena não reprova o teste de contraste (ele só confere as que existem): a parte
  // pintada com ela sai preta, ou some. Conta o que é pintado: as partes fora do <defs> e os degradês que elas usam (a
  // cena de dia traz no <defs> degradês que só a noite usa).
  it.each(SCENES)('toda --cv-* que a cena %s pinta está no bloco dela', (name, Scene, night) => {
    const { container, unmount } = render(createElement(Scene, { night }))
    const used = new Set<string>()
    const read = (element: Element) => {
      const text = ['style', 'fill', 'stroke'].map((attribute) => element.getAttribute(attribute) ?? '').join(' ')
      for (const [, variable] of text.matchAll(/var\((--cv-[\w-]+)\)/g)) used.add(variable)
    }
    for (const element of container.querySelectorAll('svg *')) {
      if (element.closest('defs')) continue
      read(element)
      for (const attribute of ['fill', 'stroke']) {
        const id = /^url\(#([\w-]+)\)$/.exec(element.getAttribute(attribute) ?? '')?.[1]
        if (id) for (const stop of container.querySelectorAll(`[id='${id}'] *`)) read(stop)
      }
    }
    unmount()
    const block = new RegExp(`\\[data-cover='${name}'\\] \\{([^}]*)\\}`).exec(CSS)?.[1] ?? ''
    const defined = new Set([...block.matchAll(/(--cv-[\w-]+)\s*:/g)].map(([, variable]) => variable))
    expect(used.size).toBeGreaterThan(0)
    expect([...used].filter((variable) => !defined.has(variable))).toEqual([])
  })

  it('abaixo de 1024px, a lua e o sol somem, porque a coluna passa por ali', () => {
    expect(CSS).toMatch(
      /@media \(max-width: 1023\.98px\) \{\s*\[data-cover\] \[data-part='sky-light'\] \{\s*display: none;\s*\}\s*\}/,
    )
  })

  it('as cenas não têm cor escrita no TSX', () => {
    for (const file of ['./CobreScene.tsx', './LenteScene.tsx', './PbScene.tsx', './sky.tsx']) {
      expect(readProjectFile(file), file).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    }
  })

  it('tempos escritos no elemento ficam entre 0,6 s e 30 s, e o que mexe na transparência dura pelo menos 2 s', () => {
    expect([...FADES]).toContain('twinkle')
    for (const [name, Scene, night] of SCENES) {
      for (const node of animated(Scene, night)) {
        const duration = node.style.animationDuration
        if (duration === '') continue
        const label = `${name} ${node.dataset.anim} ${duration}`
        expect(seconds(duration), label).toBeGreaterThanOrEqual(FADES.has(node.dataset.anim ?? '') ? 2 : 0.6)
        expect(seconds(duration), label).toBeLessThanOrEqual(30)
      }
    }
  })

  it('as fontes das capas (cenas, céu, partes e CSS) pesam no máximo 30 KB em gzip', () => {
    const files = [
      './CobreScene.tsx',
      './LenteScene.tsx',
      './PbScene.tsx',
      './sky.tsx',
      './scene-parts.ts',
      './covers.css',
    ]
    const text = files.map(readProjectFile).join('\n')
    expect(gzipSync(text).byteLength).toBeLessThanOrEqual(30_720)
  })
})

describe('Cobre', () => {
  it('Cobre dia tem o bando e o brilho do sol, sem lua', () => {
    const { container } = render(<CobreScene night={false} />)
    expect(container.querySelector("[data-anim='flock']")).not.toBeNull()
    expect(container.querySelector("[data-anim='glow']")).not.toBeNull()
    expect(container.querySelector("[data-part='sky-light']")).toBeNull()
  })

  it('Cobre noite tem a lua no lugar, estrelas que piscam e a estrela cadente', () => {
    const { container } = render(<CobreScene night />)
    expectSkyLightInPlace(container)
    expect(container.querySelectorAll("[data-anim='twinkle']").length).toBeGreaterThanOrEqual(12)
    expect(container.querySelectorAll("[data-anim='shooting-star']")).toHaveLength(1)
  })
})

describe('Lente', () => {
  it('Lente dia tem pássaros indo e vindo e o brilho da água, sem raposa', () => {
    const { container } = render(<LenteScene night={false} />)
    expect(container.querySelectorAll("[data-anim='birds']").length).toBeGreaterThanOrEqual(2)
    expect(container.querySelector("[data-anim='glint']")).not.toBeNull()
    expect(container.querySelector("[data-part='fox']")).toBeNull()
  })

  it('Lente noite tem a raposa bebendo no meio da cena, com os círculos na água', () => {
    const { container } = render(<LenteScene night />)
    expectNearTheMiddle(container, 'fox')
    expect(container.querySelectorAll("[data-anim='fox-drink']")).toHaveLength(1)
    expect(container.querySelectorAll("[data-anim='ripple']").length).toBeGreaterThanOrEqual(2)
    expect(container.querySelector("[data-anim='moonpath']")).not.toBeNull()
    expect(container.querySelectorAll("[data-anim='firefly']").length).toBeGreaterThanOrEqual(4)
    expectSkyLightInPlace(container)
  })
})

describe('Preto e branco', () => {
  it('PB dia tem neve leve e os lobos correndo, sem lanterna', () => {
    const { container } = render(<PbScene night={false} />)
    const flakes = container.querySelectorAll("[data-anim='snow']").length
    expect(flakes).toBeGreaterThanOrEqual(12)
    expect(flakes).toBeLessThanOrEqual(30)
    expect(container.querySelectorAll("[data-anim='wolf-legs']")).toHaveLength(8)
    expect(container.querySelector("[data-anim='lantern']")).toBeNull()
    expectNearTheMiddle(container, 'sled')
    expectSkyLightInPlace(container)
  })

  it('PB noite tem neve caindo, a lanterna, estrelas e os lobos correndo', () => {
    const { container } = render(<PbScene night />)
    expect(container.querySelectorAll("[data-anim='snow']").length).toBeGreaterThanOrEqual(30)
    expect(container.querySelectorAll("[data-anim='lantern']")).toHaveLength(1)
    expect(container.querySelectorAll("[data-anim='twinkle']").length).toBeGreaterThanOrEqual(8)
    expect(container.querySelectorAll("[data-anim='wolf-legs']")).toHaveLength(8)
    expectNearTheMiddle(container, 'sled')
    expectSkyLightInPlace(container)
  })
})
