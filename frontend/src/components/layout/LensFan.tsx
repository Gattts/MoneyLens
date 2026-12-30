import { PlusIcon } from 'lucide-react'
import {
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useLocation, useNavigate } from 'react-router'

import { cn } from '@/lib/utils'

import { FAN_SHORTCUTS, type FanShortcut, PAY_SHORTCUT, fanPoints, fanShiftX } from './fan-geometry'

const STAGGER_MS = 40
/** Segurar a lente por este tempo, no celular e com voz no navegador, abre a gaveta já ouvindo. */
const HOLD_MS = 450
/** Duração da volta dos atalhos para dentro da lente (a transição de cada um, mais os atrasos). */
const closeMs = (count: number) => 200 + STAGGER_MS * (count - 1)

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const isDesktop = () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 48rem)').matches

/** O leque aberto (ou voltando para a lente), a página em que abriu e os atalhos que mostrou. */
type FanState = { phase: 'open' | 'closing'; key: string; shortcuts: readonly FanShortcut[] } | null

/** A gaveta da lente, no celular. Quem a guarda é o Shell; a lente a abre, a fecha e avisa quando o dedo sai. */
export interface LensFanDrawer {
  open: boolean
  /** O navegador tem voz: segurar a lente abre a gaveta ouvindo. */
  voice: boolean
  onOpen: (options: { listen: boolean }) => void
  onClose: () => void
  /** O dedo saiu da lente depois do segurar (soltou, saiu de cima ou o navegador cancelou o toque). */
  onRelease: () => void
}

/**
 * A lente da barra flutuante. Tocar abre o leque de atalhos em volta dela; Esc, tocar fora, escolher um atalho ou
 * mudar de página fecha. Fechando, os atalhos voltam para dentro da lente antes de sumir. Com `onPayInvoice` (quem tem
 * cartão), o leque do computador ganha o 5º atalho, "Pagar fatura". No celular, com `drawer`, o toque abre também a
 * gaveta (o campo de frase na barra), e segurar 450 ms, com voz no navegador, abre só a gaveta, já ouvindo. Com o
 * leque ou a gaveta abertos, a lente vira um X, e tocar nela fecha os dois.
 */
export function LensFan({
  onNewTransaction,
  onPayInvoice,
  drawer,
  lensRef,
}: {
  onNewTransaction: () => void
  onPayInvoice?: () => void
  drawer?: LensFanDrawer
  /** A lente, para quem precisa pôr o foco nela (o Shell, depois de salvar na gaveta). */
  lensRef?: RefObject<HTMLButtonElement | null>
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const [stored, setFan] = useState<FanState>(null)
  // No celular, o leque desliza para a esquerda se a ponta dele fosse passar da borda (medido ao abrir, abaixo).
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
  /**
   * O toque de agora: o temporizador do segurar; `held`, o toque virou um segurar (o clique que vem dele não conta);
   * `holding`, o dedo ainda está na lente depois do segurar.
   */
  const press = useRef<{ timer?: number; held: boolean; holding: boolean }>({ held: false, holding: false })
  // O temporizador chama a gaveta de agora, e não a do render do pointerdown.
  const latestDrawer = useRef(drawer)
  useEffect(() => {
    latestDrawer.current = drawer
  })
  const drawerOpen = drawer?.open === true
  const expanded = open || drawerOpen
  const shortcuts = fan?.shortcuts ?? FAN_SHORTCUTS
  const count = shortcuts.length
  const desktopPoints = fanPoints(count, 'computador')
  const mobilePoints = fanPoints(count, 'celular')

  const openFan = () => {
    // A lista fica guardada ao abrir: o leque não muda de tamanho aberto (os cartões podem chegar depois).
    const list = isDesktop() && onPayInvoice ? [...FAN_SHORTCUTS, PAY_SHORTCUT] : FAN_SHORTCUTS
    setFan({ phase: 'open', key: location.key, shortcuts: list })
  }

  // No celular, o leque desliza para a esquerda se a ponta dele fosse passar da borda. A medida é feita quando o leque
  // já está na página, antes de ele aparecer na tela: a gaveta, que abre junto, leva a lente para a ponta da barra.
  useLayoutEffect(() => {
    if (!open) return
    const rect = lens.current?.getBoundingClientRect()
    setShift(
      rect && !isDesktop() ? fanShiftX(rect.left + rect.width / 2, window.innerWidth, fanPoints(count, 'celular')) : 0,
    )
  }, [open, count])

  const clearHold = () => {
    window.clearTimeout(press.current.timer)
    press.current.timer = undefined
  }
  /** O dedo saiu: o segurar acaba, e a gaveta fica sabendo (uma vez só, por toque). */
  const endPress = () => {
    clearHold()
    if (!press.current.holding) return
    press.current.holding = false
    drawer?.onRelease()
  }
  useEffect(() => {
    const current = press.current
    return () => window.clearTimeout(current.timer)
  }, [])

  /** Abre o leque e, no celular, a gaveta. */
  const openAll = () => {
    openFan()
    if (!isDesktop()) drawer?.onOpen({ listen: false })
  }
  const close = (focusLens: boolean) => {
    setFan((current) => (current && !prefersReducedMotion() ? { ...current, phase: 'closing' } : null))
    if (focusLens) lens.current?.focus()
  }

  useEffect(() => {
    if (open) items.current[0]?.focus()
  }, [open])

  useEffect(() => {
    if (stored?.phase !== 'closing') return
    const timer = window.setTimeout(() => setFan(null), closeMs(stored.shortcuts.length))
    return () => window.clearTimeout(timer)
  }, [stored])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) {
        setFan((current) => current && { ...current, phase: 'closing' })
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const choose = (shortcut: FanShortcut) => {
    if (drawer?.open) drawer.onClose()
    if (shortcut.to) {
      setFan(null) // a página vai mudar: nada de animação de volta
      navigate(shortcut.to)
    } else {
      close(false)
      if (shortcut.id === 'pagar') onPayInvoice?.()
      else onNewTransaction()
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close(true)
      // O leque abriu junto com a gaveta: fecham juntos.
      if (drawer?.open) drawer.onClose()
      return
    }
    const current = items.current.findIndex((item) => item === document.activeElement)
    if (current === -1) return
    const last = shortcuts.length - 1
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
    items.current[(target[event.key] + shortcuts.length) % shortcuts.length]?.focus()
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
        ref={(node) => {
          lens.current = node
          if (lensRef) lensRef.current = node
        }}
        type="button"
        aria-label="Criar"
        aria-haspopup="menu"
        aria-expanded={expanded}
        aria-controls={open ? 'leque' : undefined}
        onPointerDown={(event) => {
          press.current.held = false
          if (!drawer?.voice || expanded || event.button !== 0 || isDesktop()) return
          clearHold()
          press.current.timer = window.setTimeout(() => {
            Object.assign(press.current, { timer: undefined, held: true, holding: true })
            latestDrawer.current?.onOpen({ listen: true })
          }, HOLD_MS)
        }}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onPointerLeave={endPress}
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          // O clique que vem de um segurar não conta; o do Enter e do espaço (`detail` 0) conta sempre.
          if (press.current.held) {
            press.current.held = false
            if (event.detail > 0) return
          }
          if (!expanded) openAll()
          else {
            close(true)
            if (drawer?.open) drawer.onClose()
          }
        }}
        onContextMenu={(event) => {
          // No Android, segurar dispara o menu de contexto e não o clique. Com voz, quem cuida do segurar é o
          // temporizador: o menu de contexto não abre nada.
          event.preventDefault()
          if (press.current.held || expanded || (drawer?.voice && !isDesktop())) return
          openAll()
        }}
        className={cn(
          'relative flex size-12 items-center justify-center rounded-full shadow-lg shadow-brand/40 ring-4 ring-background transition-colors duration-200 outline-none select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring motion-reduce:transition-none',
          expanded ? 'bg-dock text-dock-foreground' : 'bg-brand text-brand-foreground',
        )}
      >
        <span aria-hidden="true" className="absolute inset-1 rounded-full border border-current opacity-30" />
        <PlusIcon
          aria-hidden
          className={cn(
            'size-6 transition-transform duration-200 motion-reduce:transition-none',
            expanded && 'rotate-45',
          )}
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
          {shortcuts.map((shortcut, index) => {
            const Icon = shortcut.icon
            const order = open ? index : shortcuts.length - 1 - index
            const style = {
              '--fan-x': `${desktopPoints[index].x}px`,
              '--fan-y': `${desktopPoints[index].y}px`,
              '--fan-x-m': `${mobilePoints[index].x}px`,
              '--fan-y-m': `${mobilePoints[index].y}px`,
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
                <span className="rounded-full bg-popover px-1.5 text-[0.7rem] leading-4 font-semibold whitespace-nowrap text-popover-foreground shadow-xs">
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
