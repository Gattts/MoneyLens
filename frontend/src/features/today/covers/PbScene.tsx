import { pinePath, polygonPath, scatter, seeded, snowBandsPath } from './scene-parts'
import { Sky } from './sky'

/*
 * As montanhas nevadas de pb() do script das maquetes, com o trenó da pessoa de parka e os quatro lobos perto do meio
 * da cena (regra 3). Do lado da coluna (x < 686), nenhum pico sobe acima de y = 357, a borda de baixo da faixa do texto
 * (regra 1): a altura de cada pico é cortada só no quanto ele chega lá; do lado do card, as montanhas ficam com a
 * altura do script.
 */
const BASE_Y = 438
const BAND_RIGHT = 686
const BAND_BOTTOM = 357
const SLED_X = 530
const SLED_Y = 553

type Tree = [x: number, y: number, h: number, w: number]

/** As montanhas (mountains() do script, com a semente 21): cada pico tem a encosta clara e a escura. */
function mountains(): { lit: string; shade: string } {
  const next = seeded(21)
  const uniform = (min: number, max: number) => min + next() * (max - min)
  const lit: string[] = []
  const shade: string[] = []
  for (let x = -40; x < 1100; x += uniform(90, 140)) {
    const h = uniform(70, 128)
    const half = uniform(150, 230) / 2
    // O quanto do pico entra na faixa: inteiro com o topo do lado da coluna; do lado do card, só a encosta da esquerda.
    const reach = x < BAND_RIGHT ? 1 : 1 - (x - BAND_RIGHT) / half
    const height = reach > 0 ? Math.min(h, (BASE_Y - BAND_BOTTOM) / reach) : h
    const top: [number, number] = [x, BASE_Y - height]
    lit.push(polygonPath([[x - half, BASE_Y], top, [x, BASE_Y]]))
    shade.push(polygonPath([top, [x + half, BASE_Y], [x, BASE_Y]]))
  }
  return { lit: lit.join(' '), shade: shade.join(' ') }
}

const MOUNTAINS = mountains()
const HILLS = [
  ['--cv-hill-far', 'M0 446 C 160 430, 320 452, 480 440 S 800 426, 1040 444 V650 H0 Z'],
  ['--cv-hill-mid', 'M0 500 C 140 484, 300 504, 460 494 S 760 480, 1040 498 V650 H0 Z'],
  ['--cv-hill-near', 'M0 562 C 150 546, 300 566, 450 557 S 750 549, 900 556 S 1000 552, 1040 560 V650 H0 Z'],
] as const
const FRONT_HILL = 'M0 612 C 200 598, 420 614, 640 606 S 900 596, 1040 608 V650 H0 Z'
const SMALL_TREES: Tree[] = [
  [470, 448, 34, 15],
  [492, 450, 44, 19],
  [516, 447, 30, 13],
  [300, 500, 40, 17],
  [326, 502, 52, 22],
]
const BIG_TREES: Tree[] = [
  [30, 618, 120, 50],
  [72, 622, 96, 40],
  [982, 606, 150, 60],
  [1022, 610, 116, 48],
]
const trees = (list: Tree[]) => list.map((tree) => pinePath(...tree)).join(' ')
const snow = (list: Tree[]) => list.map((tree) => snowBandsPath(...tree)).join(' ')
/** O rastro na neve, atrás do trenó (o do script, levado junto com ele). */
const TRACK = [
  'M514 554 C 424 558, 334 550, 234 563 S 64 572, -36 566',
  'M514 558 C 424 562, 334 554, 234 567 S 64 576, -36 570',
]

const STARS = scatter(9, 34, { x: [0, 1040], y: [0, 330] })
const TWINKLING = 12
const twinkleTime = seeded(10)
const TWINKLES = Array.from({ length: TWINKLING }, () => ({
  animationDuration: `${(3 + 4 * twinkleTime()).toFixed(1)}s`,
  animationDelay: `${(-7 * twinkleTime()).toFixed(1)}s`,
}))

/** Os flocos, de 8 a 14 s cada, já espalhados pelo atraso negativo. A pose parada é a neve parada no ar. */
function flakes(count: number) {
  const next = seeded(17)
  const uniform = (min: number, max: number) => min + next() * (max - min)
  const tenth = (value: number) => Math.round(value * 10) / 10
  return Array.from({ length: count }, () => {
    const x = tenth(uniform(0, 1040))
    const y = tenth(uniform(0, 650))
    const r = tenth(uniform(1, 2.2))
    const duration = uniform(8, 14)
    return {
      x,
      y,
      r,
      style: { animationDuration: `${duration.toFixed(1)}s`, animationDelay: `${(-duration * next()).toFixed(1)}s` },
    }
  })
}
const DAY_FLAKES = flakes(20)
const NIGHT_FLAKES = flakes(40)

/** As patas de um lobo (wolf() do script): pose 0 e pose 1, que se alternam de lobo para lobo. */
const WOLF_LEGS = [
  {
    front: [
      [42, -12, 52, -3],
      [39, -11, 45, -1],
    ],
    back: [
      [16, -11, 6, -3],
      [20, -10, 12, -1],
    ],
  },
  {
    front: [
      [42, -12, 46, -1],
      [39, -11, 36, -1],
    ],
    back: [
      [16, -11, 22, -1],
      [20, -10, 27, -2],
    ],
  },
]

/**
 * Um lobo de perfil correndo para a direita. Cada par de patas gira pelo quadril; o de trás anda meio passo atrás do
 * da frente, e cada lobo começa num ponto do passo.
 */
function Wolf({ x, index }: { x: number; index: number }) {
  const legs = WOLF_LEGS[index % 2]
  const step = -0.2 * index
  return (
    <g transform={`translate(${x} -1)`}>
      <g strokeWidth="3.2" strokeLinecap="round" style={{ stroke: 'var(--cv-team)' }}>
        {[legs.front, legs.back].map((pair, side) => (
          <g key={side} data-anim="wolf-legs" style={{ animationDelay: `${(step - 0.4 * side).toFixed(1)}s` }}>
            {pair.map(([x1, y1, x2, y2]) => (
              <line key={x1} x1={x1} y1={y1} x2={x2} y2={y2} />
            ))}
          </g>
        ))}
      </g>
      <path d="M12 -16 C 4 -21, -3 -17, -7 -10 C 0 -12, 6 -12, 12 -12 Z" />
      <ellipse cx="27" cy="-15" rx="16" ry="7" />
      <ellipse cx="41" cy="-17" rx="7" ry="7" />
      <ellipse cx="50" cy="-22" rx="6" ry="5" />
      <path d="M54 -24.5 L62 -21 L54 -18 Z" />
      <path d="M46 -25 L47 -32 L50 -26 Z" />
      <path d="M49 -26 L51.5 -32.5 L53 -25 Z" />
    </g>
  )
}

/** O trenó com a pessoa de parka atrás, em pé, e os quatro lobos na frente (sled_team() do script). (0, 0): o chão. */
function SledTeam({ night }: { night: boolean }) {
  return (
    <g data-part="sled" transform={`translate(${SLED_X} ${SLED_Y})`}>
      <g fill="none" strokeLinecap="round" style={{ stroke: 'var(--cv-team)' }}>
        <path d="M-18 0 L58 0 C 66 0, 70 -4, 68 -10" strokeWidth="2.6" />
        <line x1="12" y1="0" x2="12" y2="-9" strokeWidth="2" />
        <line x1="34" y1="0" x2="34" y2="-9" strokeWidth="2" />
        <line x1="56" y1="0" x2="56" y2="-9" strokeWidth="2" />
        <line x1="8" y1="-8" x2="4" y2="-31" strokeWidth="2.6" />
        <line x1="64" y1="-7" x2="280" y2="-14" strokeWidth="1.4" />
        <line x1="-10" y1="0" x2="-8" y2="-15" strokeWidth="4" />
        <line x1="-4" y1="0" x2="-3" y2="-15" strokeWidth="4" />
        <line x1="-3" y1="-33" x2="4" y2="-29" strokeWidth="4" />
      </g>
      <g style={{ fill: 'var(--cv-team)' }}>
        <rect x="8" y="-11" width="52" height="4" rx="1.5" />
        <rect x="18" y="-22" width="32" height="12" rx="4" />
        <path d="M-15 -13 C -16 -24, -13 -35, -8 -41 L-1 -41 C 3 -35, 3 -24, 2 -13 Z" />
        <circle cx="-5" cy="-46" r="7.5" />
        <ellipse cx="-2.5" cy="-46" rx="3" ry="4" style={{ fill: 'var(--cv-detail-face)' }} />
        {[84, 140, 196, 252].map((x, index) => (
          <Wolf key={x} x={x} index={index} />
        ))}
      </g>
      {night && (
        <g data-anim="lantern">
          <circle cx="4" cy="-31" r="26" fill="url(#cv-lantern)" />
          <circle cx="4" cy="-31" r="3.2" style={{ fill: 'var(--cv-detail-lantern)' }} />
        </g>
      )}
    </g>
  )
}

/** De dia, o sol com o halo; de noite, as estrelas (parte delas pisca) e a lua. Os dois na regra 2. */
function SkyLight({ night }: { night: boolean }) {
  return (
    <>
      {night && (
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
      )}
      <g data-part="sky-light" transform={night ? 'translate(575 110)' : 'translate(575 165)'}>
        <circle r={night ? 48 : 56} fill="url(#cv-glow)" />
        {night ? (
          <circle r="16" style={{ fill: 'var(--cv-light-moon)' }} />
        ) : (
          <circle r="20" opacity="0.9" style={{ fill: 'var(--cv-light-sun)' }} />
        )}
      </g>
    </>
  )
}

/** Preto e branco: as montanhas nevadas com o trenó e os lobos e, à noite, a lanterna acesa. */
export function PbScene({ night }: { night: boolean }) {
  return (
    <svg
      viewBox="0 0 1040 650"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      data-night={night ? '' : undefined}
    >
      <defs>
        {/* Os brilhos já vêm com a cor misturada ao que está atrás: a opacidade vai de 1 a 0. */}
        <radialGradient id="cv-glow">
          <stop offset="0" style={{ stopColor: 'var(--cv-glow)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-glow)', stopOpacity: 0 }} />
        </radialGradient>
        <radialGradient id="cv-lantern">
          <stop offset="0" style={{ stopColor: 'var(--cv-detail-lantern-glow)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-detail-lantern-glow)', stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <Sky />
      <SkyLight night={night} />
      <path d={MOUNTAINS.lit} style={{ fill: 'var(--cv-mountain-lit)' }} />
      <path d={MOUNTAINS.shade} style={{ fill: 'var(--cv-mountain-shade)' }} />
      <g strokeWidth="1.2" style={{ stroke: 'var(--cv-edge)' }}>
        {HILLS.map(([color, d]) => (
          <path key={color} d={d} style={{ fill: `var(${color})` }} />
        ))}
      </g>
      <path d={trees(SMALL_TREES)} style={{ fill: 'var(--cv-trees)' }} />
      <path d={snow(SMALL_TREES)} style={{ fill: 'var(--cv-snow)' }} />
      <g fill="none" strokeWidth="1.6" strokeLinecap="round" style={{ stroke: 'var(--cv-track)' }}>
        {TRACK.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <SledTeam night={night} />
      <path d={FRONT_HILL} strokeWidth="1.2" style={{ fill: 'var(--cv-hill-front)', stroke: 'var(--cv-edge)' }} />
      <path d={trees(BIG_TREES)} style={{ fill: 'var(--cv-trees)' }} />
      <path d={snow(BIG_TREES)} style={{ fill: 'var(--cv-snow)' }} />
      <g opacity={night ? 0.6 : 0.85} style={{ fill: 'var(--cv-detail-flake)' }}>
        {(night ? NIGHT_FLAKES : DAY_FLAKES).map(({ x, y, r, style }, index) => (
          <circle key={index} data-anim="snow" cx={x} cy={y} r={r} style={style} />
        ))}
      </g>
    </svg>
  )
}
