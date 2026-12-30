import type { CSSProperties, ReactNode } from 'react'
import { Link, useLocation } from 'react-router'

import { cn } from '@/lib/utils'

import { activeDockItem, DOCK_ITEMS, navLinkTarget } from './nav-items'
import { usePillRow } from './use-pill-row'

// `relative` deixa os itens por cima da pílula, que vem antes deles na linha.
const ITEM =
  'relative flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 py-1 text-sm font-semibold leading-none motion-press outline-none focus-visible:ring-2 focus-visible:ring-dock-active'
const MOVE = 'duration-(--motion-base) ease-(--ease-out-soft)'

/** A gaveta da lente, no celular: o campo de frase no lugar dos itens e, acima da barra, o card (ou os avisos). */
export interface DockDrawer {
  field: ReactNode
  card: ReactNode
  /** O que o teclado do celular tira de baixo da tela, em px (o `useKeyboardInset`): a barra sobe isso. */
  inset: number
}

const PILL =
  'max-md:rounded-full max-md:border max-md:border-dock-border max-md:bg-dock max-md:p-1.5 max-md:shadow-lg max-md:shadow-black/20 max-md:backdrop-blur-md'

/**
 * A barra flutuante, presa embaixo e centralizada. Os itens mostram só o ícone; o aceso mostra também o nome, com a
 * pílula atrás dele. Ao trocar de página, a pílula desliza até o item novo enquanto o nome dele abre e o do antigo fecha.
 * O nome fica no leitor de tela em todos os itens. `children` é o lugar da lente: no computador fica dentro da barra,
 * no fim; no celular, num botão redondo ao lado dela. Em Configurações, Usuários e páginas sem item, nada acende.
 * Com `drawer` (a gaveta da lente, no celular), o campo de frase toma o lugar dos itens, a barra ocupa a largura da
 * tela e sobe com o teclado, e o card fica acima dela. A raiz marca a gaveta (`data-lens-drawer`): um toque dentro dela
 * não a fecha.
 */
export function Dock({ children, drawer }: { children?: ReactNode; drawer?: DockDrawer }) {
  const { pathname, search } = useLocation()
  const current = activeDockItem(pathname)
  const active = DOCK_ITEMS.findIndex((item) => item.to === current)
  const { row, items, labels, texts, fullWidths, target, instant } = usePillRow<HTMLAnchorElement>(
    DOCK_ITEMS.length,
    active,
    !drawer,
  )

  return (
    <div
      data-lens-drawer={drawer ? '' : undefined}
      style={drawer ? ({ '--keyboard-inset': `${drawer.inset}px` } as CSSProperties) : undefined}
      className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom)+var(--keyboard-inset,0px))] z-40 flex justify-center px-3"
    >
      <div
        className={cn(
          'pointer-events-auto relative flex items-center gap-2 md:gap-1 md:rounded-full md:border md:border-dock-border md:bg-dock md:p-1.5 md:pr-2 md:shadow-lg md:shadow-black/20 md:backdrop-blur-md',
          drawer && 'w-full max-w-xl',
        )}
      >
        {drawer && (
          // A sombra fica na caixa: ela rola, e cortaria a do card. `empty:hidden`: sem card nem aviso, a caixa não ocupa
          // lugar nem pega toques acima da barra.
          <div className="absolute inset-x-0 bottom-full mb-3 max-h-[50dvh] overflow-y-auto rounded-2xl shadow-lg empty:hidden">
            {drawer.card}
          </div>
        )}
        {drawer ? (
          <div className={cn('min-w-0 flex-1', PILL)}>{drawer.field}</div>
        ) : (
          <nav aria-label="Principal" className={cn('flex items-center text-dock-foreground', PILL)}>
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
        )}
        {children}
      </div>
    </div>
  )
}
