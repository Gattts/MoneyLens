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

  it('as cenas não têm cor escrita no TSX', () => {
    for (const file of ['./CobreScene.tsx', './LenteScene.tsx', './PbScene.tsx', './sky.tsx']) {
      expect(readProjectFile(file), file).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    }
  })

  it('tempos escritos no elemento ficam entre 0,6 s e 30 s', () => {
    for (const [name, Scene, night] of SCENES) {
      for (const node of animated(Scene, night)) {
        const duration = node.style.animationDuration
        if (duration === '') continue
        expect(seconds(duration), `${name} ${node.dataset.anim} ${duration}`).toBeGreaterThanOrEqual(0.6)
        expect(seconds(duration), `${name} ${node.dataset.anim} ${duration}`).toBeLessThanOrEqual(30)
      }
    }
  })

  it('as capas pesam no máximo 30 KB comprimidas', () => {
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
