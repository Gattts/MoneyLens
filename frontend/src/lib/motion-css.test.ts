import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// Lê o movimento direto do index.css, como o teste de contraste lê as cores: a spec (13.2) pede uma curva só, nada
// acima de 400 ms, nada em loop fora da tela de entrar, e tudo parado para quem pediu menos movimento. O loop das
// capas da Hoje mora no covers.css, com regras próprias (spec da Hoje, 8.10 e 8.11), conferidas no fim deste arquivo.

// O caminho vai numa variável: com o texto direto no new URL(...), o Vite troca o endereço pelo do servidor.
const readProjectFile = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const CSS = readProjectFile('../index.css').replace(/\/\*[\s\S]*?\*\//g, '')

type Rule = { selector: string; body: string; media: string[] }

/** As regras do CSS, com as de dentro de @media, @supports e @layer; o corpo das @keyframes fica de fora. */
function rulesOf(source: string, media: string[] = []): Rule[] {
  const rules: Rule[] = []
  let depth = 0
  let start = 0
  let header = ''
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (char === '{') {
      if (depth === 0) header = source.slice(start, index).replace(/^[\s;]*/, '')
      depth += 1
      if (depth === 1) start = index + 1
    } else if (char === '}') {
      depth -= 1
      if (depth === 0) {
        const body = source.slice(start, index)
        const selector = header.replace(/\s+/g, ' ').trim()
        if (/^@(media|supports|layer)\b/.test(selector)) rules.push(...rulesOf(body, [...media, selector]))
        else if (!selector.startsWith('@keyframes')) rules.push({ selector, body, media })
        start = index + 1
      }
    } else if (char === ';' && depth === 0) {
      start = index + 1
    }
  }
  return rules
}

const RULES = rulesOf(CSS)

/** Declarações de um corpo de regra (sem as regras aninhadas), propriedade → valor. */
function declarations(body: string): Record<string, string> {
  const flat = body.replace(/[^{};]*\{[^{}]*\}/g, '')
  return Object.fromEntries(
    flat
      .split(';')
      .map((line) => line.trim())
      .filter((line) => line.includes(':'))
      .map((line) => {
        const colon = line.indexOf(':')
        return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()]
      }),
  )
}

const ms = (value: string) => (value.endsWith('ms') ? Number.parseFloat(value) : Number.parseFloat(value) * 1000)

describe('movimento no index.css', () => {
  it('menos movimento desliga animações e transições em tudo, sem atraso', () => {
    const reduce = RULES.find(
      (rule) =>
        rule.selector === '*, ::before, ::after' &&
        rule.media.some((media) => media.includes('prefers-reduced-motion: reduce')),
    )
    expect(reduce).toBeDefined()
    expect(declarations(reduce!.body)).toMatchObject({
      'animation-duration': '1ms !important',
      'animation-delay': '0ms !important',
      'animation-iteration-count': '1 !important',
      'transition-duration': '1ms !important',
      'transition-delay': '0ms !important',
      'scroll-behavior': 'auto !important',
    })
  })

  it('a curva é uma só, e os tempos ficam dentro dos limites', () => {
    const root = declarations(RULES.find((rule) => rule.selector === ':root')!.body)
    expect(root['--ease-out-soft']).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(ms(root['--motion-fast'])).toBeLessThanOrEqual(150)
    expect(ms(root['--motion-base'])).toBeLessThanOrEqual(250)
    // Nenhuma outra curva escrita à mão: todo o resto usa a variável.
    expect(CSS.match(/cubic-bezier\(/g)).toHaveLength(1)
    const durations = [...CSS.matchAll(/(?:animation|transition)(?:-duration)?\s*:\s*([^;]+);/g)].flatMap(
      ([, value]) => value.match(/(?<![\w-])\d+(?:\.\d+)?m?s\b/g) ?? [],
    )
    expect(durations.length).toBeGreaterThan(0)
    for (const duration of durations) expect(ms(duration), duration).toBeLessThanOrEqual(400)
  })

  it('as animações de entrada, de barra e do sino existem; no index.css, nada fica em loop fora da tela de entrar (o loop das capas mora no covers.css)', () => {
    for (const name of ['motion-enter', 'motion-grow', 'motion-wiggle']) {
      expect(CSS).toMatch(new RegExp(`@keyframes ${name}\\s*\\{`))
    }
    // "enter" e "exit" são do tw-animate-css (janelas, folhas e menus do shadcn): redefinir trocaria a animação deles.
    expect(CSS).not.toMatch(/@keyframes (enter|exit)\b/)
    for (const name of ['.motion-press', '.motion-enter', '.motion-grow', '.motion-wiggle']) {
      expect(RULES.some((rule) => rule.selector === name)).toBe(true)
    }
    const looping = RULES.filter((rule) => /\binfinite\b/.test(rule.body))
    for (const rule of looping) expect(rule.selector).toMatch(/^\.auth-/)
  })

  it('os atalhos do leque afundam ao pressionar pelo círculo, sem mexer na animação do leque', () => {
    const press = RULES.find((rule) => rule.selector === '.fan-item:active > :first-child')
    expect(press).toBeDefined()
    expect(declarations(press!.body)).toMatchObject({ scale: '0.97' })
  })

  it('a página nova entra em sequência: até 6 blocos, 40 ms entre eles', () => {
    const page = RULES.find((rule) => rule.selector === '[data-page] > *')
    expect(page).toBeDefined()
    expect(declarations(page!.body)['animation-delay']).toBe('calc(min(var(--i, 0), 5) * 40ms)')
    expect(declarations(RULES.find((rule) => rule.selector === '[data-page] > :nth-child(n + 6)')!.body)).toMatchObject(
      {
        '--i': '5',
      },
    )
  })
})

const COVERS = readProjectFile('../features/today/covers/covers.css').replace(/\/\*[\s\S]*?\*\//g, '')

/** As @keyframes do primeiro nível do CSS: nome → corpo. */
function keyframesOf(source: string): Map<string, string> {
  const frames = new Map<string, string>()
  let depth = 0
  let start = 0
  let header = ''
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (char === '{') {
      if (depth === 0) {
        header = source
          .slice(start, index)
          .replace(/^[\s;]*/, '')
          .replace(/\s+/g, ' ')
          .trim()
        start = index + 1
      }
      depth += 1
    } else if (char === '}') {
      depth -= 1
      if (depth === 0) {
        const match = /^@keyframes ([\w-]+)$/.exec(header)
        if (match) frames.set(match[1], source.slice(start, index))
        start = index + 1
      }
    } else if (char === ';' && depth === 0) {
      start = index + 1
    }
  }
  return frames
}

const COVER_PROPERTIES = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity'])
const ANIMATION_WORDS = new Set([
  'linear',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'step-start',
  'step-end',
  'infinite',
  'normal',
  'reverse',
  'alternate',
  'alternate-reverse',
  'none',
  'forwards',
  'backwards',
  'both',
  'running',
  'paused',
])
const TIME = /^-?\d+(?:\.\d+)?m?s$/

/**
 * O que foge das regras de movimento das capas; vazio quando está tudo certo. Cada animação anda em loop, dura de
 * 600 ms a 30 s, usa curva por palavra e só mexe em posição, tamanho, giro e transparência; a que mexe na
 * transparência dura pelo menos 2 s, para nada piscar forte.
 */
function coverMotionProblems(source: string): string[] {
  const problems: string[] = []
  const frames = keyframesOf(source)
  if (source.includes('cubic-bezier(')) problems.push('curva escrita à mão: cubic-bezier(')
  for (const [name, body] of frames) {
    if (!name.startsWith('cv-')) problems.push(`@keyframes ${name}: o nome não começa por cv-`)
    for (const [, property] of body.matchAll(/([\w-]+)\s*:/g)) {
      if (!COVER_PROPERTIES.has(property)) problems.push(`@keyframes ${name} mexe em ${property}`)
    }
  }
  for (const rule of rulesOf(source)) {
    for (const [property, value] of Object.entries(declarations(rule.body))) {
      if (property === 'animation-duration') {
        for (const time of value.split(/\s*,\s*/)) {
          if (!(ms(time) >= 600 && ms(time) <= 30_000)) problems.push(`${rule.selector}: dura ${time}`)
        }
      }
      if (property !== 'animation' || /^none( !important)?$/.test(value)) continue
      for (const item of value.split(/,(?![^(]*\))/)) {
        const where = `${rule.selector} (${item.trim()})`
        const tokens = item.trim().split(/\s+/)
        const times = tokens.filter((token) => TIME.test(token))
        const name = tokens.find((token) => !TIME.test(token) && !ANIMATION_WORDS.has(token) && !/^[\d!]/.test(token))
        const duration = times.length > 0 ? ms(times[0]) : Number.NaN
        if (!(duration >= 600 && duration <= 30_000)) problems.push(`${where}: dura ${times[0] ?? 'nada'}`)
        if (!tokens.includes('infinite')) problems.push(`${where}: não é infinite`)
        const frame = name === undefined ? undefined : frames.get(name)
        if (frame === undefined) problems.push(`${where}: sem @keyframes ${name ?? ''} no covers.css`)
        else if (/\bopacity\s*:/.test(frame) && duration < 2000)
          problems.push(`${where}: mexe na opacidade em menos de 2 s`)
      }
    }
  }
  return problems
}

describe('movimento das capas (covers.css)', () => {
  const COVER_RULES = rulesOf(COVERS)

  it('para com a aba escondida, e fica parado de vez para quem pediu menos movimento', () => {
    const paused = COVER_RULES.find(
      (rule) => rule.selector === '[data-cover][data-paused] [data-anim]' && rule.media.length === 0,
    )
    expect(paused).toBeDefined()
    expect(declarations(paused!.body)).toEqual({ 'animation-play-state': 'paused' })
    // Mais específica que a regra global de 1 ms do index.css, ganha dela: a capa nem chega a andar uma vez.
    const reduce = COVER_RULES.find(
      (rule) =>
        rule.selector === '[data-cover] [data-anim]' &&
        rule.media.some((media) => media.includes('prefers-reduced-motion: reduce')),
    )
    expect(reduce).toBeDefined()
    expect(declarations(reduce!.body)).toEqual({ animation: 'none !important' })
  })

  it('cada parte animada gira e cresce em volta do próprio centro', () => {
    const base = COVER_RULES.find((rule) => rule.selector === '[data-cover] [data-anim]' && rule.media.length === 0)
    expect(base).toBeDefined()
    expect(declarations(base!.body)).toMatchObject({ 'transform-box': 'fill-box', 'transform-origin': 'center' })
  })

  it('tudo anda em loop, devagar, com curva por palavra, e só mexe em posição, tamanho, giro e transparência', () => {
    expect(coverMotionProblems(COVERS)).toEqual([])
  })

  it('a conferência acusa cada regra quebrada, e deixa passar o que está certo', () => {
    const good = `
      @keyframes cv-drift { 0%, 100% { translate: 0 0; } 50% { translate: 6px -2px; opacity: 0.6; } }
      [data-cover] [data-anim='x'] { animation: cv-drift 8s ease-in-out -2s infinite; }
    `
    expect(coverMotionProblems(good)).toEqual([])
    const bad = `
      @keyframes flock { 50% { translate: 4px 0; } }
      @keyframes cv-blink { 50% { opacity: 0; } }
      @keyframes cv-paint { 50% { fill: red; } }
      [data-cover] [data-anim='a'] { animation: flock 0.2s linear infinite; }
      [data-cover] [data-anim='b'] { animation: cv-blink 1s ease-in-out infinite; }
      [data-cover] [data-anim='c'] { animation: cv-paint 40s cubic-bezier(0.1, 0.2, 0.3, 1) 2; }
      [data-cover] [data-anim='d'] { animation: cv-missing 6s linear infinite; }
      [data-cover] [data-anim='e'] { animation-duration: 45s; }
    `
    const problems = coverMotionProblems(bad)
    const expected = [
      /^curva escrita à mão/,
      /^@keyframes flock: o nome não começa por cv-/,
      /^@keyframes cv-paint mexe em fill/,
      /'a'.*dura 0\.2s/,
      /'b'.*mexe na opacidade em menos de 2 s/,
      /'c'.*dura 40s/,
      /'c'.*não é infinite/,
      /'d'.*sem @keyframes cv-missing/,
      /'e'.*dura 45s/,
    ]
    for (const pattern of expected)
      expect(
        problems.some((problem) => pattern.test(problem)),
        String(pattern),
      ).toBe(true)
    expect(problems).toHaveLength(expected.length)
  })
})
