import { scatter, seeded } from './scene-parts'
import { Sky } from './sky'

/*
 * Os morros do símbolo #morros da maquete: a crista, três morros e as árvores. A crista desceu 18 para os picos do lado
 * da coluna ficarem abaixo de y = 357, fora da faixa do texto (x < 686).
 */
const RIDGE =
  'M0 423 L70 398 L140 416 L230 370 L310 408 L395 383 L470 406 L560 358 L640 398 L720 374 L800 404 L880 366 L960 393 L1040 378 V650 H0 Z'
const HILLS = [
  [
    '--cv-hill-1',
    'M0 448 C 90 424, 170 436, 250 414 S 410 446, 490 426 S 650 396, 730 426 S 910 446, 1040 416 V650 H0 Z',
  ],
  ['--cv-hill-2', 'M0 496 C 120 466, 230 486, 330 466 S 530 498, 630 478 S 830 452, 1040 486 V650 H0 Z'],
  ['--cv-hill-3', 'M0 556 C 140 526, 270 548, 390 532 S 610 558, 730 542 S 930 518, 1040 546 V650 H0 Z'],
] as const
const TREES =
  'M60 560 l9 -34 l9 34 z M82 556 l12 -46 l12 46 z M112 560 l8 -28 l8 28 z M800 548 l10 -38 l10 38 z M826 546 l14 -54 l14 54 z M860 550 l9 -32 l9 32 z M884 546 l12 -44 l12 44 z M918 552 l8 -26 l8 26 z M0 650 V600 C 160 584, 330 598, 520 590 S 860 576, 1040 596 V650 Z'

/** Um pássaro em "m" aberto: 4·s de largura. */
const bird = (x: number, y: number, s: number) => `M${x} ${y} q${s} ${-s} ${2 * s} 0 q${s} ${-s} ${2 * s} 0`
const FLOCK = [bird(0, 0, 4), bird(22, -10, 3), bird(40, 2, 3.5), bird(16, 14, 2.5)].join(' ')

const STARS = scatter(31, 44, { x: [0, 1040], y: [0, 340] })
const TWINKLING = 16
const twinkleTime = seeded(32)
const TWINKLES = Array.from({ length: TWINKLING }, () => ({
  animationDuration: `${(3 + 4 * twinkleTime()).toFixed(1)}s`,
  animationDelay: `${(-7 * twinkleTime()).toFixed(1)}s`,
}))

/** De dia: o brilho do sol atrás da crista, à direita da faixa do texto, mesmo no maior tamanho do pulso. */
function SunGlow() {
  return <circle data-anim="glow" cx="880" cy="408" r="185" fill="url(#cv-glow)" />
}

/** O bando cruza o céu da direita para a esquerda; parado, fica entre a coluna e o card. */
function Flock() {
  return (
    <g data-anim="flock" transform="translate(560 205)">
      <path
        d={FLOCK}
        fill="none"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: 'var(--cv-detail-bird)' }}
      />
    </g>
  )
}

/** De noite: as estrelas (parte delas pisca), a estrela cadente, escondida quando parada, e a lua com o halo. */
function NightSky() {
  return (
    <>
      <g opacity="0.75" style={{ fill: 'var(--cv-detail-star)' }}>
        {STARS.map(({ x, y, r }, index) =>
          index < TWINKLING ? (
            <circle key={index} data-anim="twinkle" cx={x} cy={y} r={r} style={TWINKLES[index]} />
          ) : (
            <circle key={index} cx={x} cy={y} r={r} />
          ),
        )}
      </g>
      <path
        data-anim="shooting-star"
        d="M960 50 l64 -26"
        opacity="0"
        fill="none"
        stroke="url(#cv-trail)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <g data-part="sky-light" transform="translate(560 112)">
        <circle r="56" fill="url(#cv-glow)" />
        <circle r="17" style={{ fill: 'var(--cv-light-moon)' }} />
      </g>
    </>
  )
}

/** Cobre: as montanhas ao pôr do sol e, à noite, com lua e estrelas. */
export function CobreScene({ night }: { night: boolean }) {
  return (
    <svg
      viewBox="0 0 1040 650"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      data-night={night ? '' : undefined}
    >
      <defs>
        {/* O brilho já vem com a cor misturada ao céu: a opacidade vai de 1 a 0. */}
        <radialGradient id="cv-glow">
          <stop offset="0" style={{ stopColor: 'var(--cv-glow)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-glow)', stopOpacity: 0 }} />
        </radialGradient>
        <linearGradient id="cv-trail">
          <stop offset="0" style={{ stopColor: 'var(--cv-detail-star)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-detail-star)', stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <Sky />
      {night ? <NightSky /> : <SunGlow />}
      <path d={RIDGE} style={{ fill: 'var(--cv-ridge)' }} />
      {HILLS.map(([color, d]) => (
        <path key={color} d={d} style={{ fill: `var(${color})` }} />
      ))}
      <path d={TREES} style={{ fill: 'var(--cv-trees)' }} />
      {!night && <Flock />}
    </svg>
  )
}
