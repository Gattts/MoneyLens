import { PlusIcon } from 'lucide-react'
import { type CSSProperties, type FocusEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { cn } from '@/lib/utils'

import { FAN_SHORTCUTS, type FanShortcut, fanPoints, fanShiftX } from './fan-geometry'

const DESKTOP = fanPoints(FAN_SHORTCUTS.length, 'computador')
const MOBILE = fanPoints(FAN_SHORTCUTS.length, 'celular')
const STAGGER_MS = 40
/** Duração da volta dos atalhos para dentro da lente (a transição de cada um, mais os atrasos). */
const CLOSE_MS = 200 + STAGGER_MS * (FAN_SHORTCUTS.length - 1)

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const isDesktop = () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 48rem)').matches

type FanState = { phase: 'open' | 'closing'; key: string } | null

/**
 * A lente da barra flutuante. Tocar (ou segurar, no celular) abre o leque de atalhos em volta dela; Esc, tocar fora,
 * escolher um atalho ou mudar de página fecha. Fechando, os atalhos voltam para dentro da lente antes de sumir.
 */
export function LensFan({ onNewTransaction }: { onNewTransaction: () => void }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [stored, setFan] = useState<FanState>(null)
  // No celular, o leque desliza para a esquerda se a ponta dele fosse passar da borda (medido ao abrir).
  const [shift, setShift] = useState(0)
  // O leque é da página em que abriu: mudar de página o fecha e o esquece, para que voltar e avançar no navegador
  // não o reabram (a página de volta tem a mesma chave de antes).
  const [page, setPage] = useState(location.key)
  if (page !== location.key) {
    setPage(location.key)
    setFan(null)
  }
  const fan = stored?.key === location.key ? stored : null
  const open = fan?.phase === 'open'
  const closing = fan?.phase === 'closing'
  const wrapper = useRef<HTMLDivElement>(null)
  const lens = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])

  const openFan = () => {
    const rect = lens.current?.getBoundingClientRect()
    setShift(rect && !isDesktop() ? fanShiftX(rect.left + rect.width / 2, window.innerWidth, MOBILE) : 0)
    setFan({ phase: 'open', key: location.key })
  }
  const close = (focusLens: boolean) => {
    setFan(prefersReducedMotion() ? null : { phase: 'closing', key: location.key })
    if (focusLens) lens.current?.focus()
  }

  useEffect(() => {
    if (open) items.current[0]?.focus()
  }, [open])

  useEffect(() => {
    if (stored?.phase !== 'closing') return
    const timer = window.setTimeout(() => setFan(null), CLOSE_MS)
    return () => window.clearTimeout(timer)
  }, [stored])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setFan({ phase: 'closing', key: location.key })
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, location.key])

  const choose = (shortcut: FanShortcut) => {
    if (shortcut.to) {
      setFan(null) // a página vai mudar: nada de animação de volta
      navigate(shortcut.to)
    } else {
      close(false)
      onNewTransaction()
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close(true)
      return
    }
    const current = items.current.findIndex((item) => item === document.activeElement)
    if (current === -1) return
    const last = FAN_SHORTCUTS.length - 1
    // O Tab no último atalho sai do leque, muitas vezes para fora da página: um foco sem destino, que o onBlur ignora
    // de propósito (Safari). Fecha aqui, sem segurar o foco.
    if (event.key === 'Tab' && !event.shiftKey && current === last) {
      close(false)
      return
    }
    const target: Record<string, number> = {
      ArrowRight: current + 1,
      ArrowDown: current + 1,
      ArrowLeft: current - 1,
      ArrowUp: current - 1,
      Home: 0,
      End: last,
    }
    if (!(event.key in target)) return
    event.preventDefault()
    items.current[(target[event.key] + FAN_SHORTCUTS.length) % FAN_SHORTCUTS.length]?.focus()
  }

  // O Tab que sai do leque (ou o foco que vai para uma janela) também fecha, sem puxar o foco de volta. Foco que sai
  // para lugar nenhum não conta: no Safari e no iPhone, o botão clicado não ganha foco e o atalho focado perde o foco
  // já no mousedown, antes do clique; o clique fora já fecha pelo pointerdown.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const to = event.relatedTarget as Node | null
    if (open && to && !event.currentTarget.contains(to)) close(false)
  }

  return (
    <div ref={wrapper} className="relative md:-translate-y-2" onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={lens}
        type="button"
        aria-label="Criar"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? 'leque' : undefined}
        onClick={() => (open ? close(true) : openFan())}
        onContextMenu={(event) => {
          // No Android, segurar dispara o menu de contexto e não o clique. A voz chega no projeto 2.
          event.preventDefault()
          if (!open) openFan()
        }}
        className={cn(
          'relative flex size-12 items-center justify-center rounded-full shadow-lg shadow-brand/40 ring-4 ring-background transition-colors duration-200 outline-none select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring motion-reduce:transition-none',
          open ? 'bg-dock text-dock-foreground' : 'bg-brand text-brand-foreground',
        )}
      >
        <span aria-hidden="true" className="absolute inset-1 rounded-full border border-current opacity-30" />
        <PlusIcon
          aria-hidden
          className={cn('size-6 transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-45')}
        />
      </button>
      {(open || closing) && (
        <div
          id={open ? 'leque' : undefined}
          role={open ? 'menu' : undefined}
          aria-label={open ? 'Criar' : undefined}
          aria-hidden={closing || undefined}
          inert={closing}
          style={shift ? { translate: `${shift}px 0` } : undefined}
          className="pointer-events-none absolute top-1/2 left-1/2 z-10"
        >
          {FAN_SHORTCUTS.map((shortcut, index) => {
            const Icon = shortcut.icon
            const order = open ? index : FAN_SHORTCUTS.length - 1 - index
            const style = {
              '--fan-x': `${DESKTOP[index].x}px`,
              '--fan-y': `${DESKTOP[index].y}px`,
              '--fan-x-m': `${MOBILE[index].x}px`,
              '--fan-y-m': `${MOBILE[index].y}px`,
              transitionDelay: `${order * STAGGER_MS}ms`,
            } as CSSProperties
            return (
              <button
                key={shortcut.id}
                ref={(element) => {
                  items.current[index] = element
                }}
                type="button"
                role="menuitem"
                data-state={open ? 'open' : 'closing'}
                style={style}
                onClick={() => choose(shortcut)}
                className="fan-item group pointer-events-auto absolute top-0 left-0 flex min-w-12 flex-col items-center gap-1 outline-none"
              >
                <span className="flex size-11 items-center justify-center rounded-full border bg-popover text-brand shadow-md group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring">
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="rounded-full bg-popover px-1.5 text-[0.7rem] leading-4 font-semibold text-popover-foreground shadow-xs">
                  {shortcut.label}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
