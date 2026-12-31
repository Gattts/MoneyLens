import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { SPEND_MIX } from '../features/month-calendar/calendar'
import { SCENES, type SceneName } from '../features/today/covers/scenes'

// Lê as cores das paletas direto do index.css e confere o contraste de cada par de cor que leva texto ou borda.
// Cores só em #rrggbb ou rgb(r g b / a%): qualquer outro formato reprova, para nada escapar da conta.

type RGB = [number, number, number]
type Color = { rgb: RGB; alpha: number }

// O caminho vai numa variável: com o texto direto no new URL(...), o Vite troca o endereço pelo do servidor.
const readProjectFile = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const CSS = readProjectFile('../index.css')

/** Regras do primeiro nível do CSS: seletor (espaços normalizados) → corpo. */
function topLevelRules(source: string): Map<string, string> {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = new Map<string, string>()
  let depth = 0
  let start = 0
  let prelude = ''
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '{') {
      if (depth === 0) {
        prelude = text.slice(start, i).trim().replace(/\s+/g, ' ')
        start = i + 1
      }
      depth++
    } else if (char === '}') {
      depth--
      if (depth === 0) {
        rules.set(prelude, text.slice(start, i))
        start = i + 1
      }
    } else if (char === ';' && depth === 0) {
      start = i + 1
    }
  }
  return rules
}

function declarations(body: string): Map<string, string> {
  const vars = new Map<string, string>()
  for (const part of body.split(';')) {
    const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(part)
    if (match) vars.set(match[1], match[2].replace(/\s+/g, ' '))
  }
  return vars
}

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i
const RGB_FN = /^rgb\(\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*(?:\/\s*(\d{1,3}(?:\.\d+)?)%\s*)?\)$/
const ANY_COLOR = /#[0-9a-f]{6}\b|rgb\([^)]*\)/gi

function parseColor(value: string): Color {
  const hex = HEX.exec(value.trim())
  if (hex) return { rgb: [1, 2, 3].map((i) => parseInt(hex[i], 16)) as RGB, alpha: 1 }
  const rgb = RGB_FN.exec(value.trim())
  if (rgb)
    return { rgb: [1, 2, 3].map((i) => Number(rgb[i])) as RGB, alpha: rgb[4] === undefined ? 1 : Number(rgb[4]) / 100 }
  throw new Error(`cor fora do formato #rrggbb ou rgb(r g b / a%): ${value}`)
}

/** As cores de um fundo (degradês e cor sólida). Reprova se sobrar cor em outro formato. */
function backgroundColors(value: string): Color[] {
  const leftover = value.replace(ANY_COLOR, '').replace(/transparent/g, '')
  if (/#|\b(rgba|hsla?|hwb|oklch|oklab|lab|lch|color)\(/i.test(leftover)) {
    throw new Error(`--app-bg com cor fora do formato #rrggbb ou rgb(r g b / a%): ${value}`)
  }
  return (value.match(ANY_COLOR) ?? []).map(parseColor)
}

function over(top: Color, bottom: RGB): RGB {
  return top.rgb.map((channel, i) => channel * top.alpha + bottom[i] * (1 - top.alpha)) as RGB
}

function luminance(rgb: RGB): number {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: RGB, b: RGB): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const hex = (rgb: RGB) => '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')

const BADGE_MIX = 0.15
const LIGHT_MONEY = ':root, [data-palette]'
const DARK_MONEY = '.dark, .dark[data-palette]'
const BLOCKS = [
  { name: 'cobre claro', selector: ":root, [data-palette='cobre']", money: LIGHT_MONEY },
  { name: 'lente claro', selector: "[data-palette='lente']", money: LIGHT_MONEY },
  { name: 'pb claro', selector: "[data-palette='pb']", money: LIGHT_MONEY },
  { name: 'cobre escuro', selector: ".dark, .dark[data-palette='cobre']", money: DARK_MONEY },
  { name: 'lente escuro', selector: ".dark[data-palette='lente']", money: DARK_MONEY },
  { name: 'pb escuro', selector: ".dark[data-palette='pb']", money: DARK_MONEY },
]

const PALETTE_VARS = [
  '--app-font',
  '--app-bg',
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--primary',
  '--primary-foreground',
  '--brand',
  '--brand-foreground',
  '--secondary',
  '--secondary-foreground',
  '--muted',
  '--muted-foreground',
  '--accent',
  '--accent-foreground',
  '--destructive',
  '--border',
  '--input',
  '--ring',
  '--dock',
  '--dock-foreground',
  '--dock-active',
  '--dock-border',
  '--dock-pill',
  '--dock-pill-foreground',
  '--needs',
  '--wants',
  '--savings',
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5',
]

// As cores da Hoje por cima da capa: o céu atrás da coluna, a luz e a sombra da paisagem e o vidro de cada parte.
const TODAY_VARS = [
  'sky-1',
  'sky-2',
  'land-light',
  'land-dark',
  'text',
  'muted',
  'accent',
  'income',
  'expense',
  'avatar-foreground',
  'hover',
  'chip',
  'chip-border',
  'chip-foreground',
  'notice',
  'notice-foreground',
  'notice-muted',
  'notice-icon',
  'notice-icon-bg',
  'notice-go',
  'notice-go-foreground',
  'card',
  'card-border',
  'card-divider',
].map((name) => `--today-${name}`)

const rules = topLevelRules(CSS)

function block(selector: string): Map<string, string> {
  const body = rules.get(selector)
  if (body === undefined) throw new Error(`index.css sem o bloco ${selector}`)
  return declarations(body)
}

function load(selector: string, money: string) {
  const vars = block(selector)
  const moneyVars = block(money)
  const read = (name: string) => {
    const value = vars.get(name) ?? moneyVars.get(name)
    if (value === undefined) throw new Error(`falta ${name}`)
    return parseColor(value)
  }
  return { vars, moneyVars, read }
}

describe.each(BLOCKS)('paleta $name', ({ selector, money }) => {
  it('define todas as variáveis', () => {
    const { vars, moneyVars } = load(selector, money)
    expect([...PALETTE_VARS, ...TODAY_VARS].filter((name) => !vars.has(name))).toEqual([])
    expect(['--income', '--expense', '--warning', '--warning-fill'].filter((name) => !moneyVars.has(name))).toEqual([])
  })

  it('passa no contraste mínimo de cada par', () => {
    const { vars, read } = load(selector, money)
    const background = read('--background')
    expect(background.alpha).toBe(1)
    const popover = read('--popover')
    expect(popover.alpha).toBe(1)

    const base = [background.rgb, ...backgroundColors(vars.get('--app-bg') ?? '').map((c) => over(c, background.rgb))]
    const card = read('--card')
    const surfaces = [...base, ...base.map((surface) => over(card, surface))]
    const cardOnBackground = over(card, background.rgb)

    const failures: string[] = []
    const check = (label: string, fg: Color, bg: RGB, minimum: number) => {
      const ratio = contrast(over(fg, bg), bg)
      if (ratio < minimum) failures.push(`${label} sobre ${hex(bg)}: ${ratio.toFixed(2)} < ${minimum}`)
    }

    const texts = ['--foreground', '--card-foreground', '--muted-foreground', '--destructive']
    // A poupança também é texto: o valor das linhas de aporte, o chip "Investido" e o cartão Poupança.
    const moneyTexts = ['--income', '--expense', '--warning', '--savings']
    for (const surface of surfaces) {
      for (const name of [...texts, ...moneyTexts]) check(name, read(name), surface, 4.5)
      for (const name of ['--input', '--ring']) check(name, read(name), surface, 3)
    }
    // O --primary também é texto: links, botões de texto e destaques.
    for (const surface of surfaces) check('--primary (texto)', read('--primary'), surface, 4.5)
    // Os selos do termômetro no Resumo (THERMOMETER_STYLES em DashboardPage.tsx; mudar lá pede mudar aqui): no
    // claro, a cor a 10% por cima do card; no escuro, a cor a 15% misturada ao fundo da página, um selo opaco que
    // escurece o card em vez de clarear (a cor clara por cima do card escuro tira contraste do texto).
    const badges = [
      ['--income', '--income'],
      ['--warning', '--warning-fill'],
      ['--expense', '--expense'],
    ] as const
    const dark = money === DARK_MONEY
    const cardSurfaces = base.map((surface) => over(card, surface))
    for (const [text, fill] of badges) {
      const tint = { rgb: read(fill).rgb, alpha: dark ? BADGE_MIX : 0.1 }
      const seals = dark ? [over(tint, background.rgb)] : cardSurfaces.map((surface) => over(tint, surface))
      for (const seal of seals) check(`selo ${text}`, read(text), seal, 4.5)
    }
    // Os tons do calendário do Resumo (SPEND_MIX em features/month-calendar/calendar.ts): o número do dia, na cor do
    // texto do card, por cima da cor de saída a SPEND_MIX por cima do card.
    for (const mix of SPEND_MIX) {
      for (const surface of cardSurfaces) {
        const tone = over({ rgb: read('--expense').rgb, alpha: mix }, surface)
        check(`dia do calendário ${mix}`, read('--card-foreground'), tone, 4.5)
      }
    }
    // As janelas usam o --popover, sempre opaco.
    for (const name of ['--popover-foreground', '--muted-foreground', '--destructive', ...moneyTexts]) {
      check(name, read(name), popover.rgb, 4.5)
    }
    for (const name of ['--input', '--ring']) check(name, read(name), popover.rgb, 3)

    const solid = (name: string) => over(read(name), background.rgb)
    check('--primary-foreground', read('--primary-foreground'), solid('--primary'), 4.5)
    check('--secondary-foreground', read('--secondary-foreground'), solid('--secondary'), 4.5)
    check('--accent-foreground', read('--accent-foreground'), solid('--accent'), 4.5)
    check('--muted-foreground', read('--muted-foreground'), solid('--muted'), 4.5)
    check('--dock-foreground', read('--dock-foreground'), solid('--dock'), 4.5)
    check('--dock-active', read('--dock-active'), solid('--dock'), 4.5)
    // O nome e o ícone do item aceso ficam por cima da pílula, que fica por cima da barra.
    check('--dock-pill-foreground', read('--dock-pill-foreground'), over(read('--dock-pill'), solid('--dock')), 4.5)
    check('--brand-foreground', read('--brand-foreground'), solid('--brand'), 3)
    check('--brand', read('--brand'), background.rgb, 3)
    check('--brand', read('--brand'), cardOnBackground, 3)

    expect(failures).toEqual([])
  })

  it('passa no contraste por cima da capa', () => {
    const { read } = load(selector, money)
    const today = (name: string) => read(`--today-${name}`)
    const [sky1, sky2] = [today('sky-1'), today('sky-2')]
    expect([sky1.alpha, sky2.alpha]).toEqual([1, 1])
    // O texto da coluna fica sobre o céu: as duas cores dele e o meio do caminho entre elas.
    const skies = [sky1.rgb, sky2.rgb, sky1.rgb.map((channel, i) => (channel + sky2.rgb[i]) / 2) as RGB]
    // O que tem vidro (atalho, aviso, card, barra) pode cair sobre qualquer parte da paisagem ou do céu.
    const landscape = [today('land-light').rgb, today('land-dark').rgb, sky1.rgb, sky2.rgb]

    const failures: string[] = []
    const check = (label: string, fg: Color, bg: RGB, minimum: number) => {
      const ratio = contrast(over(fg, bg), bg)
      if (ratio < minimum) failures.push(`${label} sobre ${hex(bg)}: ${ratio.toFixed(2)} < ${minimum}`)
    }

    for (const sky of skies) {
      for (const name of ['text', 'muted', 'income', 'expense']) check(`--today-${name}`, today(name), sky, 4.5)
    }
    check('--today-accent', today('accent'), sky1.rgb, 3)
    check('--today-text sobre o hover', today('text'), over(today('hover'), sky1.rgb), 3)
    check('--today-avatar-foreground', today('avatar-foreground'), over(today('text'), sky1.rgb), 4.5)
    // A seta de enviar do campo de frase, no círculo da cor do texto do chip.
    check('--background na seta do campo de frase', read('--background'), today('chip-foreground').rgb, 3)

    // O botão de contorno do card, no escuro, usa bg-input/30.
    const dark = money === DARK_MONEY
    const input = read('--input')
    for (const b of landscape) {
      // Vale também para o texto de exemplo do campo de frase, na mesma cor (com menos, o Cobre claro reprova).
      check('--today-chip-foreground', today('chip-foreground'), over(today('chip'), b), 4.5)
      const notice = over(today('notice'), b)
      check('--today-notice-foreground', today('notice-foreground'), notice, 4.5)
      check('--today-notice-muted', today('notice-muted'), notice, 4.5)
      check('--today-notice-icon', today('notice-icon'), over(today('notice-icon-bg'), notice), 3)
      check('--today-notice-go-foreground', today('notice-go-foreground'), over(today('notice-go'), notice), 4.5)
      const card = over(today('card'), b)
      for (const name of [
        '--card-foreground',
        '--muted-foreground',
        '--primary',
        '--income',
        '--expense',
        '--warning',
      ]) {
        check(`${name} no card da Hoje`, read(name), card, 4.5)
      }
      check('--ring no card da Hoje', read('--ring'), card, 3)
      if (dark) {
        const outline = over({ rgb: input.rgb, alpha: input.alpha * 0.3 }, card)
        check('--card-foreground no botão de contorno do card', read('--card-foreground'), outline, 4.5)
      }
    }

    // A barra de baixo de vidro deixa a paisagem aparecer por trás.
    const dock = read('--dock')
    if (dock.alpha < 1) {
      for (const b of [today('land-light').rgb, today('land-dark').rgb]) {
        const bar = over(dock, b)
        check(
          '--dock-pill-foreground por cima da capa',
          read('--dock-pill-foreground'),
          over(read('--dock-pill'), bar),
          4.5,
        )
        check('--dock-foreground por cima da capa', read('--dock-foreground'), bar, 3)
      }
    }

    expect(failures).toEqual([])
  })
})

describe('cores das capas (covers.css)', () => {
  const COVERS = readProjectFile('../features/today/covers/covers.css')
  const PALETTE_OF: Record<SceneName, string> = {
    'cobre-dia': ":root, [data-palette='cobre']",
    'cobre-noite': ".dark, .dark[data-palette='cobre']",
    'lente-dia': "[data-palette='lente']",
    'lente-noite': ".dark[data-palette='lente']",
    'pb-dia': "[data-palette='pb']",
    'pb-noite': ".dark[data-palette='pb']",
  }
  const scenes = [...topLevelRules(COVERS)].flatMap(([selector, body]) => {
    const match = /^\[data-cover='([\w-]+)'\]$/.exec(selector)
    return match ? [{ name: match[1], vars: declarations(body) }] : []
  })

  it('todo bloco de cena tem um nome de SCENES, e toda cena tem o seu bloco', () => {
    expect(scenes.map((scene) => scene.name).sort()).toEqual([...SCENES].sort())
  })

  it('as cores das capas ficam entre o claro e o escuro da paisagem', () => {
    // A lua e o sol (--cv-light-*) e os detalhes pequenos (--cv-detail-*) ficam de fora da regra.
    const failures: string[] = []
    for (const { name, vars } of scenes) {
      const palette = block(PALETTE_OF[name as SceneName])
      const [light, dark] = ['--today-land-light', '--today-land-dark'].map((key) =>
        luminance(parseColor(palette.get(key) ?? '').rgb),
      )
      for (const [key, value] of vars) {
        if (!key.startsWith('--cv-') || /^--cv-(light|detail)-/.test(key)) continue
        const lum = luminance(parseColor(value).rgb) // lida como opaca
        if (lum < dark - 0.001 || lum > light + 0.001) failures.push(`${name} ${key}: ${value}`)
      }
    }
    expect(failures).toEqual([])
  })
})

// As contas acima valem para a tela só se cada parte da Hoje trocar as variáveis de sempre pelas --today-* conferidas:
// sem isso, o texto da coluna usaria, por exemplo, o --muted-foreground da página por cima do céu da capa.
describe('as partes da Hoje usam as cores conferidas por cima da capa', () => {
  const scope = (selector: string) => {
    const body = new RegExp(`\\n\\s*\\${selector} \\{([^}]*)\\}`).exec(CSS.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1]
    expect(body, selector).toBeDefined()
    return Object.fromEntries(
      body!
        .split(';')
        .map((line) => line.trim())
        .filter((line) => line.includes(':'))
        .map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]),
    )
  }

  it.each([
    [
      '.today-topbar',
      {
        color: 'var(--today-text)',
        '--foreground': 'var(--today-text)',
        '--brand': 'var(--today-accent)',
        '--primary': 'var(--today-text)',
        '--primary-foreground': 'var(--today-avatar-foreground)',
        '--muted': 'var(--today-hover)',
        '--ring': 'var(--today-text)',
      },
    ],
    [
      '.today-column',
      {
        color: 'var(--today-text)',
        '--foreground': 'var(--today-text)',
        '--muted-foreground': 'var(--today-muted)',
        '--income': 'var(--today-income)',
        '--expense': 'var(--today-expense)',
        '--muted': 'var(--today-hover)',
        '--primary': 'var(--today-text)',
        '--primary-foreground': 'var(--today-avatar-foreground)',
        '--ring': 'var(--today-text)',
      },
    ],
    ['.today-chip', { 'background-color': 'var(--today-chip)', color: 'var(--today-chip-foreground)' }],
    [
      '.today-notice',
      {
        'background-color': 'var(--today-notice)',
        color: 'var(--today-notice-foreground)',
        '--foreground': 'var(--today-notice-foreground)',
        '--muted-foreground': 'var(--today-notice-muted)',
        '--ring': 'var(--today-notice-foreground)',
      },
    ],
    ['.today-notice-go', { 'background-color': 'var(--today-notice-go)', color: 'var(--today-notice-go-foreground)' }],
    ['.today-card', { '--card': 'var(--today-card)', '--border': 'var(--today-card-border)' }],
    // O card dentro da coluna (o "Entendi assim") volta às cores da página, as conferidas acima sobre o card da Hoje.
    [
      '.today-column .today-card',
      {
        '--foreground': 'var(--page-foreground)',
        '--muted-foreground': 'var(--page-muted-foreground)',
        '--muted': 'var(--page-muted)',
        '--primary': 'var(--page-primary)',
        '--primary-foreground': 'var(--page-primary-foreground)',
        '--ring': 'var(--page-ring)',
        '--income': 'var(--page-income)',
        '--expense': 'var(--page-expense)',
      },
    ],
    [
      ':root',
      {
        '--page-foreground': 'var(--foreground)',
        '--page-muted-foreground': 'var(--muted-foreground)',
        '--page-muted': 'var(--muted)',
        '--page-primary': 'var(--primary)',
        '--page-primary-foreground': 'var(--primary-foreground)',
        '--page-ring': 'var(--ring)',
        '--page-income': 'var(--income)',
        '--page-expense': 'var(--expense)',
      },
    ],
  ])('%s', (selector, expected) => {
    expect(scope(selector)).toMatchObject(expected)
  })
})

describe('selos do termômetro', () => {
  const DASHBOARD = readProjectFile('../features/dashboard/DashboardPage.tsx')

  it.each([
    ['income', 'income'],
    ['warning', 'warning-fill'],
    ['expense', 'expense'],
  ])('o selo de texto --%s usa as misturas medidas aqui (10%% no claro, %s a 15%% no escuro)', (text, fill) => {
    const mix = Math.round(BADGE_MIX * 100)
    expect(DASHBOARD).toContain(
      `'bg-${fill}/10 text-${text} dark:bg-[color-mix(in_srgb,var(--${fill})_${mix}%,var(--background))]'`,
    )
  })
})
