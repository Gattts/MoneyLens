import { ArrowRightIcon, BanknoteIcon, CalendarDaysIcon, InboxIcon, WalletIcon, XIcon } from 'lucide-react'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'

import { TODAY_FOCUS } from './focus'
import { type NoticeAction, type PendingNotice, dismissNotice, dismissedKeys, withDismissed } from './today-notices'

/** O ícone decorativo de cada tipo de aviso, pelo começo da chave. */
function iconFor(key: string) {
  if (key.startsWith('saldo:')) return <WalletIcon />
  if (key.startsWith('datas:')) return <CalendarDaysIcon />
  if (key.startsWith('standby:')) return <InboxIcon />
  return <BanknoteIcon />
}

// A seta tem 36px; o `after` leva a área de toque a 44px.
const GO = `today-notice-go relative grid size-9 shrink-0 place-items-center rounded-full motion-press after:absolute after:-inset-1 ${TODAY_FOCUS} [&_svg]:size-4`

/**
 * Um aviso de pendência por vez: o primeiro da lista que a conta não escondeu hoje. O X esconde até o dia seguinte;
 * os escondidos da tela aberta ficam num estado, para o X funcionar mesmo sem `localStorage`.
 */
export function TodayNotice({
  notices,
  username,
  today,
  onAction,
  afterLast,
}: {
  notices: PendingNotice[]
  username: string
  today: string
  onAction: (action: Exclude<NoticeAction, { kind: 'link' }>) => void
  afterLast: RefObject<HTMLElement | null>
}) {
  const [hidden, setHidden] = useState(() => ({ day: today, username, keys: dismissedKeys(username, today) }))
  // Em outro dia (ou outra conta), vale o que está guardado para ele.
  const keys = hidden.day === today && hidden.username === username ? hidden.keys : dismissedKeys(username, today)
  const notice = notices.find((item) => !keys.has(item.key))
  const go = useRef<HTMLElement | null>(null)
  const moveFocus = useRef(false)

  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    // O X sumiu com o aviso: o foco vai para a seta do próximo, ou para depois do aviso quando não sobra nenhum.
    ;(go.current ?? afterLast.current)?.focus()
  }, [notice?.key, afterLast])

  if (!notice) return null

  const hide = () => {
    dismissNotice(username, notice.key, today)
    setHidden({ day: today, username, keys: withDismissed(keys, notice.key) })
    moveFocus.current = true
  }
  const { action } = notice

  return (
    <section
      aria-label="Aviso"
      className="today-notice flex items-center gap-3 rounded-2xl border border-(--today-chip-border) p-3"
    >
      <span
        aria-hidden
        className="grid size-9 shrink-0 place-items-center rounded-xl bg-(--today-notice-icon-bg) text-(--today-notice-icon) [&_svg]:size-4"
      >
        {iconFor(notice.key)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold [overflow-wrap:anywhere]">{notice.title}</p>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{notice.text}</p>
      </div>
      {action.kind === 'link' ? (
        <Link
          ref={(element) => void (go.current = element)}
          to={action.to}
          aria-label={notice.actionLabel}
          className={GO}
        >
          <ArrowRightIcon aria-hidden />
        </Link>
      ) : (
        <button
          ref={(element) => void (go.current = element)}
          type="button"
          aria-label={notice.actionLabel}
          className={GO}
          onClick={() => onAction(action)}
        >
          <ArrowRightIcon aria-hidden />
        </button>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="size-11 shrink-0 rounded-full text-muted-foreground"
        aria-label="Esconder aviso até amanhã"
        onClick={(event) => {
          // O próximo aviso troca na hora, com o X no mesmo lugar. O 2º clique de um clique (ou toque) duplo chega com
          // detail 2 e esconderia um aviso que a pessoa nem viu. O teclado manda 0.
          if (event.detail > 1) return
          hide()
        }}
      >
        <XIcon aria-hidden />
      </Button>
    </section>
  )
}
