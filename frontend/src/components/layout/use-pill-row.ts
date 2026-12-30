import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { pillTarget } from './dock-pill'

type Target = { x: number; width: number } | null

const near = (a: number, b: number) => Math.abs(a - b) < 1
const sameTarget = (a: Target, b: Target) =>
  a === b || (a !== null && b !== null && near(a.x, b.x) && near(a.width, b.width))
/** A largura calculada do elemento ("76.42px"); sem elemento, vazia. */
const textWidth = (node: HTMLElement | null | undefined) => (node ? getComputedStyle(node).width : '')
const sameWidths = (a: number[] | null, b: number[]) =>
  a !== null && a.length === b.length && a.every((width, index) => near(width, b[index]))

/**
 * A conta da pílula de uma linha de itens com ícone e nome, como a barra de baixo e as abas de Finanças. Os itens
 * mostram só o ícone, e o aceso mostra também o nome, com a pílula atrás dele. Ao trocar de item, a pílula desliza até
 * o novo enquanto o nome dele abre e o do antigo fecha. Quem usa liga `row` à linha, e `items`, `labels` (o nome que
 * abre e fecha) e `texts` (o texto inteiro do nome) a cada item, na ordem.
 */
export function usePillRow<T extends HTMLElement>(
  count: number,
  active: number,
  /** A linha está na tela: a barra some com a gaveta e volta a montar, e aí mede de novo e observa a linha nova. */
  mounted = true,
): {
  row: RefObject<HTMLDivElement | null>
  items: RefObject<(T | null)[]>
  labels: RefObject<(HTMLSpanElement | null)[]>
  texts: RefObject<(HTMLSpanElement | null)[]>
  fullWidths: number[] | null
  target: Target
  instant: boolean
} {
  const row = useRef<HTMLDivElement>(null)
  const items = useRef<(T | null)[]>([])
  const labels = useRef<(HTMLSpanElement | null)[]>([])
  const texts = useRef<(HTMLSpanElement | null)[]>([])
  // A largura inteira de cada nome; antes da primeira medida, o nome aberto fica com a largura natural.
  const [fullWidths, setFullWidths] = useState<number[] | null>(null)
  const [target, setTarget] = useState<Target>(null)
  const latest = useRef<{ fullWidths: number[] | null; target: Target }>({ fullWidths: null, target: null })
  // Sem transição na primeira pintura e quando a linha mede de novo (fonte que chegou, janela); ao trocar de item, com.
  // A troca desliga o `instant` já na pintura em que os nomes mudam de largura, para eles abrirem e fecharem andando.
  const [instant, setInstant] = useState(true)
  const [shown, setShown] = useState(active)
  if (shown !== active) {
    setShown(active)
    setInstant(false)
  }

  const measure = useCallback(() => {
    const line = row.current
    if (!line) return null
    const measured = Array.from({ length: count }, (_, index) => ({
      width: items.current[index]?.offsetWidth ?? 0,
      labelWidth: labels.current[index]?.offsetWidth ?? 0,
      // A largura de layout, que ignora o encolhimento do item apertado (o scale do motion-press entra no
      // getBoundingClientRect e faria a linha medir de novo no meio da troca). Arredonda para cima: um nome cortado em
      // fração de pixel perderia a ponta da última letra.
      labelFullWidth: Math.ceil(Number.parseFloat(textWidth(texts.current[index])) || 0),
    }))
    const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0
    const start = items.current[0]?.offsetLeft ?? 0
    return { fullWidths: measured.map((item) => item.labelFullWidth), target: pillTarget(measured, active, gap, start) }
  }, [active, count])

  // Guarda as medidas. Depois de uma mudança de tamanho (fonte que chegou, janela), só quando algo mudou de verdade, e
  // sem transição: no meio de uma troca, a conta dá o mesmo fim (é feita para isso), e nada muda.
  const sync = useCallback(
    (resized: boolean) => {
      const next = measure()
      if (!next) return
      if (resized) {
        const before = latest.current
        if (sameWidths(before.fullWidths, next.fullWidths) && sameTarget(before.target, next.target)) return
        setInstant(true)
      }
      latest.current = next
      setFullWidths(next.fullWidths)
      setTarget(next.target)
    },
    [measure],
  )

  // Antes da pintura: na primeira, a pílula já aparece no lugar; numa troca, ela sai andando junto com os nomes.
  useLayoutEffect(() => sync(false), [sync, mounted])

  useEffect(() => {
    const line = row.current
    if (!line || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => sync(true))
    observer.observe(line)
    for (const text of texts.current) if (text) observer.observe(text)
    return () => observer.disconnect()
  }, [sync, mounted])

  return { row, items, labels, texts, fullWidths, target, instant }
}
