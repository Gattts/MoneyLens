import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// Lê o movimento direto do index.css, como o teste de contraste lê as cores: a spec (13.2) pede uma curva só, nada
// acima de 400 ms, nada em loop fora da tela de entrar, e tudo parado para quem pediu menos movimento.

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

  it('as animações de entrada, de barra e do sino existem; nada fica em loop fora da tela de entrar', () => {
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
