import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

import { lupaPoints, type Point } from './lupa-points'

/** Sem tamanho medido (o jsdom não mede), desenha como no computador. */
const FALLBACK_SIZE = 256
/** Cada ponto viaja em 900 ms; os grupos saem 25 ms um depois do outro: a lupa se fecha em cerca de 1,2 s. */
const TRAVEL_MS = 900
const STAGGER_MS = 25
const GROUPS = 12
const GOLDEN_ANGLE = 2.399963

const easeOut = (progress: number) => 1 - (1 - progress) ** 3

/** Onde cada ponto começa: espalhado em volta do centro, sem sorteio. */
function scattered(index: number, size: number): Point {
  const angle = index * GOLDEN_ANGLE
  const distance = size * (0.2 + 0.45 * ((index * 0.618034) % 1))
  return { x: size / 2 + distance * Math.cos(angle), y: size / 2 + distance * Math.sin(angle) }
}

/**
 * A lupa da marca desenhada por pontos (spec 13.3): ao abrir, os pontos saem espalhados e se juntam na lupa; depois
 * cintilam de leve. É a única animação em loop do app. Para com a aba escondida e, com menos movimento pedido no
 * aparelho, aparece já pronta. As cores vêm da barra flutuante: --dock-foreground e --dock-active em 1 de cada 7.
 * O tamanho vem do CSS (className); o desenho acompanha quando ele muda.
 */
export function LupaParticles({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const ratio = window.devicePixelRatio || 1
    let size = 0
    let spacing = 4
    let targets: Point[] = []
    let starts: Point[] = []

    const layout = () => {
      size = canvas.clientWidth || FALLBACK_SIZE
      spacing = Math.max(4, size / 40)
      targets = lupaPoints(size, spacing)
      starts = targets.map((_, index) => scattered(index, size))
      canvas.width = Math.round(size * ratio)
      canvas.height = Math.round(size * ratio)
    }

    /** `elapsed` em ms desde a abertura; null desenha o estado final, parado. */
    const draw = (elapsed: number | null) => {
      const style = getComputedStyle(canvas)
      const color = style.getPropertyValue('--dock-foreground').trim() || style.color
      const accent = style.getPropertyValue('--dock-active').trim() || color
      const radius = spacing * 0.36
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, size, size)
      targets.forEach((target, index) => {
        let { x, y } = target
        let alpha = 1
        if (elapsed !== null) {
          const start = starts[index]
          const travel = (elapsed - (index % GROUPS) * STAGGER_MS) / TRAVEL_MS
          const progress = easeOut(Math.min(Math.max(travel, 0), 1))
          x = start.x + (target.x - start.x) * progress
          y = start.y + (target.y - start.y) * progress
          alpha = progress * (0.7 + 0.3 * Math.sin(elapsed / 800 + index * GOLDEN_ANGLE))
        }
        context.globalAlpha = alpha
        context.fillStyle = index % 7 === 0 ? accent : color
        context.beginPath()
        context.arc(x, y, radius, 0, 2 * Math.PI)
        context.fill()
      })
    }

    layout()
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            if ((canvas.clientWidth || FALLBACK_SIZE) === size) return
            layout()
            if (reduce) draw(null)
          })
        : null
    resize?.observe(canvas)

    if (reduce) {
      draw(null)
      return () => resize?.disconnect()
    }

    let frame = 0
    let elapsed = 0
    let origin: number | null = null
    const tick = (now: number) => {
      origin ??= now - elapsed
      elapsed = now - origin
      draw(elapsed)
      frame = window.requestAnimationFrame(tick)
    }
    const onVisibilityChange = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(frame)
        frame = 0
        origin = null // na volta, continua de onde parou
      } else if (!frame) {
        frame = window.requestAnimationFrame(tick)
      }
    }

    frame = window.requestAnimationFrame(tick)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      resize?.disconnect()
    }
  }, [])

  return <canvas ref={ref} aria-hidden className={cn('block aspect-square w-full', className)} />
}
