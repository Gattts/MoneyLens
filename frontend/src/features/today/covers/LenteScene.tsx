import type { CSSProperties } from 'react'

import { pineMirrorPath, pinePath, scatter, seeded } from './scene-parts'
import { Sky } from './sky'

/*
 * A floresta com o lago de lente() do script das maquetes. O primeiro morro desceu 20 para ficar abaixo de y = 357 do
 * lado da coluna (a faixa do texto vai até x = 686). A ponta da margem da direita foi esticada até perto do meio da
 * cena, onde a raposa bebe água (regra 3), e a lua foi de x = 600 para 575 (regra 2).
 */
const WATER = 452
const MOON_X = 575

type Tree = [x: number, y: number, h: number, w: number]

/** As duas fileiras de pinheiros da outra margem (forest_rows do script, com a semente 11). */
function forestRows(): { back: Tree[]; front: Tree[] } {
  const next = seeded(11)
  const uniform = (min: number, max: number) => min + next() * (max - min)
  const back: Tree[] = []
  for (let x = -12; x < 1060; x += uniform(17, 26)) {
    const h = uniform(46, 86)
    back.push([x + uniform(-4, 4), WATER - 6 - uniform(0, 4), h, h * 0.42])
  }
  const front: Tree[] = []
  for (let x = -4; x < 1060; x += uniform(15, 23)) {
    const h = uniform(30, 62)
    front.push([x + uniform(-4, 4), WATER + 1, h, h * 0.44])
  }
  return { back, front }
}

const FOREST = forestRows()
const BACK = FOREST.back.map((tree) => pinePath(...tree)).join(' ')
const FRONT = FOREST.front.map((tree) => pinePath(...tree)).join(' ')
const REFLECTION = FOREST.front.map(([x, , h, w]) => pineMirrorPath(x, WATER, h * 0.8, w, WATER)).join(' ')
const HILL_1 = 'M0 412 C 120 372, 220 392, 330 366 S 540 400, 650 372 S 860 350, 1040 382 V452 H0 Z'
const HILL_2 = 'M0 420 C 140 396, 260 412, 390 396 S 640 420, 760 400 S 940 388, 1040 404 V452 H0 Z'
const BANK =
  'M1040 512 C 910 520, 780 530, 649 540 C 584 545, 535 548, 506 551 L 513 556 C 584 560, 682 572, 812 598 C 910 618, 975 632, 1040 640 Z'
const BANK_TREES = (
  [
    [948, 548, 150, 58],
    [988, 552, 178, 66],
    [1028, 556, 138, 54],
    [872, 556, 86, 34],
    [18, 650, 150, 62],
    [62, 650, 118, 50],
    [104, 650, 82, 36],
  ] as Tree[]
)
  .map((tree) => pinePath(...tree))
  .join(' ')

type Line = { x1: number; x2: number; y: number; opacity: number }
const tenth = (value: number) => Math.round(value * 10) / 10
const line = (x: number, y: number, length: number, opacity: number): Line => ({
  x1: tenth(x - length / 2),
  x2: tenth(x + length / 2),
  y: tenth(y),
  opacity: tenth(opacity),
})

/** De dia, o brilho espalhado pela água; parte dele tremula, cada um no seu tempo. */
const glintNext = seeded(3)
const glintUniform = (min: number, max: number) => min + glintNext() * (max - min)
const GLINTS = Array.from({ length: 26 }, () => {
  const y = glintUniform(WATER + 30, 640)
  return line(glintUniform(80, 1000), y, glintUniform(14, 42), glintUniform(0.25, 0.6))
})
const GLINTING = 8
const GLINT_TIMES = Array.from({ length: GLINTING }, () => ({
  animationDuration: `${(3 + 2 * glintNext()).toFixed(1)}s`,
  animationDelay: `${(-5 * glintNext()).toFixed(1)}s`,
}))

/** De noite, o caminho da lua: riscos que se espalham mais quanto mais perto da margem de cá. */
const moonNext = seeded(4)
const moonUniform = (min: number, max: number) => min + moonNext() * (max - min)
const gauss = () => Math.sqrt(-2 * Math.log(1 - moonNext())) * Math.cos(2 * Math.PI * moonNext())
const MOON_LINES = Array.from({ length: 46 }, () => {
  const y = moonUniform(WATER + 8, 644)
  const spread = 14 + (y - WATER) * 0.22
  return line(MOON_X + gauss() * (spread / 2), y, moonUniform(8, 26), moonUniform(0.3, 0.85))
})

const STARS = scatter(5, 38, { x: [0, 1040], y: [0, 330] })
const TWINKLING = 14
const twinkleTime = seeded(6)
const TWINKLES = Array.from({ length: TWINKLING }, () => ({
  animationDuration: `${(3 + 4 * twinkleTime()).toFixed(1)}s`,
  animationDelay: `${(-7 * twinkleTime()).toFixed(1)}s`,
}))

/** Vaga-lumes na ponta da margem, perto da raposa, e entre as árvores da direita. */
const FIREFLIES = [
  [560, 530],
  [615, 521],
  [668, 514],
  [850, 497],
  [930, 478],
]
const fireflyTime = seeded(7)
const FIREFLY_TIMES = FIREFLIES.map(() => ({
  animationDuration: `${(3 + 3 * fireflyTime()).toFixed(1)}s`,
  animationDelay: `${(-6 * fireflyTime()).toFixed(1)}s`,
}))

/** Um pássaro em "m" aberto: 4·s de largura. */
const bird = (x: number, y: number, s: number) => `M${x} ${y} q${s} ${-s} ${2 * s} 0 q${s} ${-s} ${2 * s} 0`
const FLOCK_A = [bird(0, 0, 3), bird(22, -12, 2.5), bird(14, 16, 2)].join(' ')
const FLOCK_B = [bird(0, 0, 2.5), bird(18, 10, 2)].join(' ')

function Birds({ d, style }: { d: string; style?: CSSProperties }) {
  return (
    <g data-anim="birds" style={style}>
      <path
        d={d}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: 'var(--cv-detail-bird)' }}
      />
    </g>
  )
}

/**
 * De dia: dois bandos, um indo e outro voltando (o segundo fica num grupo espelhado, e por isso a mesma animação o
 * leva para o outro lado), e o brilho da água.
 */
function Day() {
  return (
    <>
      <g transform="translate(540 175)">
        <Birds d={FLOCK_A} />
      </g>
      <g transform="translate(600 232) scale(-1 1)">
        <Birds d={FLOCK_B} style={{ animationDuration: '30s', animationDelay: '-9s' }} />
      </g>
      <g strokeWidth="1.6" strokeLinecap="round" style={{ stroke: 'var(--cv-detail-glint)' }}>
        {GLINTS.map(({ x1, x2, y, opacity }, index) => (
          <line
            key={index}
            data-anim={index < GLINTING ? 'glint' : undefined}
            x1={x1}
            x2={x2}
            y1={y}
            y2={y}
            strokeOpacity={opacity}
            style={GLINT_TIMES[index]}
          />
        ))}
      </g>
    </>
  )
}

/** As estrelas (parte delas pisca) e a lua com o halo. */
function NightSky() {
  return (
    <>
      <g opacity="0.75" style={{ fill: 'var(--cv-detail-star)' }}>
        {STARS.map(({ x, y, r }, index) => (
          <circle
            key={index}
            data-anim={index < TWINKLING ? 'twinkle' : undefined}
            cx={x}
            cy={y}
            r={r}
            style={TWINKLES[index]}
          />
        ))}
      </g>
      <g data-part="sky-light" transform={`translate(${MOON_X} 110)`}>
        <circle r="50" fill="url(#cv-glow)" />
        <circle r="16" style={{ fill: 'var(--cv-light-moon)' }} />
      </g>
    </>
  )
}

/** O caminho da lua no lago: o reflexo, já com a cor misturada à água, e os riscos de luz. */
function MoonPath() {
  return (
    <g data-anim="moonpath">
      <ellipse cx={MOON_X} cy="552" rx="170" ry="100" fill="url(#cv-moonpath)" />
      <g strokeWidth="1.6" strokeLinecap="round" style={{ stroke: 'var(--cv-detail-glint)' }}>
        {MOON_LINES.map(({ x1, x2, y, opacity }, index) => (
          <line key={index} x1={x1} x2={x2} y1={y} y2={y} strokeOpacity={opacity} />
        ))}
      </g>
    </g>
  )
}

/**
 * A raposa de perfil, virada para a esquerda, na ponta da margem (fox() do script, com o pescoço mais grosso no ombro,
 * para não abrir um vão quando a cabeça sobe). (0, 0) são as patas. A pose é a de cabeça baixa, bebendo, com os
 * círculos abertos na água; a animação levanta a cabeça e fecha os círculos.
 */
function Fox() {
  return (
    <g data-part="fox" transform="translate(530 550)">
      <g style={{ fill: 'var(--cv-fox)' }}>
        <g strokeWidth="3.4" strokeLinecap="round" style={{ stroke: 'var(--cv-fox)' }}>
          <line x1="-14" y1="-10" x2="-16" y2="0" />
          <line x1="-9" y1="-10" x2="-10" y2="0" />
          <line x1="12" y1="-12" x2="14" y2="0" />
          <line x1="17" y1="-12" x2="20" y2="0" />
        </g>
        <ellipse cy="-16" rx="20" ry="8.5" transform="rotate(-10 0 -16)" />
        <path d="M16 -21 C 31 -25, 42 -16, 46 -5 C 39 -8, 30 -10, 17 -12 Z" />
        <ellipse
          cx="43"
          cy="-7"
          rx="4.5"
          ry="3"
          transform="rotate(48 43 -7)"
          style={{ fill: 'var(--cv-detail-fox-tip)' }}
        />
        <g data-anim="fox-drink">
          <path d="M-12 -21 L-26 -10 L-29 -2 L-16 -7 Z" />
          <ellipse cx="-31" cy="-4" rx="6" ry="4.6" transform="rotate(28 -31 -4)" />
          <path d="M-35 -3 L-42 3 L-33 1 Z" />
          <path d="M-30 -8 L-25 -15 L-25 -7 Z" />
          <path d="M-33 -8 L-30 -14 L-28 -8 Z" />
        </g>
      </g>
      <g fill="none" strokeLinecap="round" style={{ stroke: 'var(--cv-detail-ripple)' }}>
        <ellipse data-anim="ripple" cx="-42" cy="4" rx="6" ry="1.4" strokeWidth="1.2" strokeOpacity="0.75" />
        <ellipse
          data-anim="ripple"
          cx="-42"
          cy="4"
          rx="12"
          ry="2.6"
          strokeWidth="1"
          strokeOpacity="0.45"
          style={{ animationDelay: '-1.2s' }}
        />
        <ellipse
          data-anim="ripple"
          cx="-42"
          cy="4"
          rx="19"
          ry="3.8"
          strokeWidth="0.8"
          strokeOpacity="0.25"
          style={{ animationDelay: '-1s' }}
        />
      </g>
    </g>
  )
}

/** Vaga-lumes que acendem e apagam, cada um no seu tempo. */
function Fireflies() {
  return (
    <g style={{ fill: 'var(--cv-detail-firefly)' }}>
      {FIREFLIES.map(([x, y], index) => (
        <circle key={index} data-anim="firefly" cx={x} cy={y} r="2" style={FIREFLY_TIMES[index]} />
      ))}
    </g>
  )
}

/** Lente: a floresta com o lago e, à noite, a lua no lago e a raposa bebendo água. */
export function LenteScene({ night }: { night: boolean }) {
  return (
    <svg
      viewBox="0 0 1040 650"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      data-night={night ? '' : undefined}
    >
      <defs>
        <linearGradient id="cv-lake" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--cv-lake-1)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-lake-2)' }} />
        </linearGradient>
        {/* Os brilhos já vêm com a cor misturada ao que está atrás: a opacidade vai de 1 a 0. */}
        <radialGradient id="cv-glow">
          <stop offset="0" style={{ stopColor: 'var(--cv-glow)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-glow)', stopOpacity: 0 }} />
        </radialGradient>
        <radialGradient id="cv-moonpath">
          <stop offset="0" style={{ stopColor: 'var(--cv-moonpath)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-moonpath)', stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <Sky />
      {night && <NightSky />}
      <path d={HILL_1} style={{ fill: 'var(--cv-hill-1)' }} />
      <path d={HILL_2} style={{ fill: 'var(--cv-hill-2)' }} />
      <path d={BACK} style={{ fill: 'var(--cv-forest-back)' }} />
      <path d={FRONT} style={{ fill: 'var(--cv-forest-front)' }} />
      <rect y={WATER} width="1040" height={650 - WATER} fill="url(#cv-lake)" />
      <path d={REFLECTION} opacity={night ? 0.6 : 0.45} style={{ fill: 'var(--cv-reflection)' }} />
      {night ? <MoonPath /> : <Day />}
      <path d={BANK} style={{ fill: 'var(--cv-bank)' }} />
      <path d={BANK_TREES} style={{ fill: 'var(--cv-bank-trees)' }} />
      {night && (
        <>
          <Fox />
          <Fireflies />
        </>
      )}
    </svg>
  )
}
