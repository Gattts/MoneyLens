import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { cn } from '@/lib/utils'

import { pillTarget } from './dock-pill'
import { activeDockItem, DOCK_ITEMS, navLinkTarget } from './nav-items'

// `relative` deixa os itens por cima da pílula, que vem antes deles na linha.
const ITEM =
  'relative flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 py-1 text-sm font-semibold leading-none motion-press outline-none focus-visible:ring-2 focus-visible:ring-dock-active'
const MOVE = 'duration-(--motion-base) ease-(--ease-out-soft)'

type Target = { x: number; width: number } | null

const near = (a: number, b: number) => Math.abs(a - b) < 1
const sameTarget = (a: Target, b: Target) =>
  a === b || (a !== null && b !== null && near(a.x, b.x) && near(a.width, b.width))
/** A largura calculada do elemento ("76.42px"); sem elemento, vazia. */
const textWidth = (node: HTMLElement | null | undefined) => (node ? getComputedStyle(node).width : '')
const sameWidths = (a: number[] | null, b: number[]) =>
  a !== null && a.length === b.length && a.every((width, index) => near(width, b[index]))

/**
 * A barra flutuante, presa embaixo e centralizada. Os itens mostram só o ícone; o aceso mostra também o nome, com a
 * pílula atrás dele. Ao trocar de página, a pílula desliza até o item novo enquanto o nome dele abre e o do antigo fecha.
 * O nome fica no leitor de tela em todos os itens. `children` é o lugar da lente: no computador fica dentro da barra,
 * no fim; no celular, num botão redondo ao lado dela. Em Configurações, Usuários e páginas sem item, nada acende.
 */
export function Dock({ children }: { children?: ReactNode }) {
  const { pathname, search } = useLocation()
  const current = activeDockItem(pathname)
  const active = DOCK_ITEMS.findIndex((item) => item.to === current)
  const row = useRef<HTMLDivElement>(null)
  const items = useRef<(HTMLAnchorElement | null)[]>([])
  const labels = useRef<(HTMLSpanElement | null)[]>([])
  const texts = useRef<(HTMLSpanElement | null)[]>([])
  // A largura inteira de cada nome; antes da primeira medida, o nome aberto fica com a largura natural.
  const [fullWidths, setFullWidths] = useState<number[] | null>(null)
  const [target, setTarget] = useState<Target>(null)
  const latest = useRef<{ fullWidths: number[] | null; target: Target }>({ fullWidths: null, target: null })
  // Sem transição na primeira pintura e quando a barra mede de novo (fonte que chegou, janela); ao trocar de item, com.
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
    const measured = DOCK_ITEMS.map((_, index) => ({
      width: items.current[index]?.offsetWidth ?? 0,
      labelWidth: labels.current[index]?.offsetWidth ?? 0,
      // A largura de layout, que ignora o encolhimento do item apertado (o scale do motion-press entra no
      // getBoundingClientRect e faria a barra medir de novo no meio da troca). Arredonda para cima: um nome cortado em
      // fração de pixel perderia a ponta da última letra.
      labelFullWidth: Math.ceil(Number.parseFloat(textWidth(texts.current[index])) || 0),
    }))
    const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0
    const start = items.current[0]?.offsetLeft ?? 0
    return { fullWidths: measured.map((item) => item.labelFullWidth), target: pillTarget(measured, active, gap, start) }
  }, [active])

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
  useLayoutEffect(() => sync(false), [sync])

  useEffect(() => {
    const line = row.current
    if (!line || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => sync(true))
    observer.observe(line)
    for (const text of texts.current) if (text) observer.observe(text)
    return () => observer.disconnect()
  }, [sync])

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3">
      <div className="pointer-events-auto flex items-center gap-2 md:gap-1 md:rounded-full md:border md:border-dock-border md:bg-dock md:p-1.5 md:pr-2 md:shadow-lg md:shadow-black/20 md:backdrop-blur-md">
        <nav
          aria-label="Principal"
          className="flex items-center text-dock-foreground max-md:rounded-full max-md:border max-md:border-dock-border max-md:bg-dock max-md:p-1.5 max-md:shadow-lg max-md:shadow-black/20 max-md:backdrop-blur-md"
        >
          <div ref={row} className="relative flex items-center gap-1">
            <span
              data-pill
              aria-hidden
              className={cn(
                'absolute top-0 left-0 h-full rounded-full bg-dock-pill',
                !instant && `transition-[translate,width] ${MOVE}`,
                !target && 'hidden',
              )}
              style={target ? { translate: `${target.x}px 0`, width: target.width } : undefined}
            />
            {DOCK_ITEMS.map(({ to, label, icon: Icon }, index) => {
              const open = index === active
              return (
                <Link
                  key={to}
                  ref={(node) => {
                    items.current[index] = node
                  }}
                  to={navLinkTarget(to, pathname, search)}
                  aria-current={open ? 'page' : undefined}
                  // Com o nome fechado, só o ícone aparece: no computador, a dica ao passar o mouse diz o nome.
                  title={label}
                  className={cn(
                    ITEM,
                    open ? 'text-dock-pill-foreground' : 'text-dock-foreground hover:text-dock-active',
                  )}
                >
                  <Icon className="size-5 shrink-0" aria-hidden />
                  <span
                    ref={(node) => {
                      labels.current[index] = node
                    }}
                    data-open={open || undefined}
                    className={cn('block overflow-hidden', !instant && `transition-[width] ${MOVE}`)}
                    style={{ width: open ? (fullWidths?.[index] ?? 'auto') : 0 }}
                  >
                    <span
                      ref={(node) => {
                        texts.current[index] = node
                      }}
                      className="block w-max whitespace-nowrap pl-1.5"
                    >
                      {label}
                    </span>
                  </span>
                </Link>
              )
            })}
          </div>
        </nav>
        {children}
      </div>
    </div>
  )
}
