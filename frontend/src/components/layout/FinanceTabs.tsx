import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { cn } from '@/lib/utils'

import { FINANCE_TABS, financeTabFor, navLinkTarget } from './nav-items'
import { centeredScrollLeft, edgeFades } from './tabs-scroll'
import { usePillRow } from './use-pill-row'

// As abas são desenhadas como os itens da barra de baixo. No celular, cada uma tem pelo menos 44 × 44, o alvo de toque
// da spec; no computador, 36px de altura. A cápsula fica com 2,875rem (3,375rem no celular): essas alturas estão
// copiadas no AppToaster, e mudou aqui, muda lá. `relative` deixa as abas por cima da pílula, que vem antes delas.
const TAB =
  'relative flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-2.5 py-1 text-sm font-semibold leading-none motion-press outline-none focus-visible:ring-2 focus-visible:ring-dock-active md:min-h-9 md:min-w-9 md:px-3'
const MOVE = 'duration-(--motion-base) ease-(--ease-out-soft)'

/**
 * As abas de Finanças, no alto do conteúdo, numa cápsula com as cores da barra de baixo, que marca onde a barra começa
 * e termina. Cada aba mostra o ícone; a aberta mostra também o nome, com a pílula atrás, e ao trocar de aba a pílula
 * desliza como na barra de baixo. Todas têm o nome para o leitor de tela e, no computador, na dica do mouse. Quando
 * não cabem, a linha rola para o lado dentro da cápsula, sem barra de rolagem à mostra, e um esmaecido na borda avisa
 * que há mais abas daquele lado (o CSS mora no index.css). Ao chegar, a aba aberta já aparece, centralizada quando dá,
 * sem animação. A barra rola junto com a página.
 */
export function FinanceTabs() {
  const { pathname, search } = useLocation()
  const current = financeTabFor(pathname)
  const active = FINANCE_TABS.findIndex((tab) => tab.to === current)
  const { row, items, labels, texts, fullWidths, target, instant } = usePillRow<HTMLAnchorElement>(
    FINANCE_TABS.length,
    active,
  )
  // A parte que rola fica dentro da cápsula, com o respiro dela: assim o anel de foco das abas não é cortado.
  const view = useRef<HTMLDivElement>(null)
  const [fades, setFades] = useState({ left: false, right: false })

  const measure = useCallback(() => {
    const scroller = view.current
    if (!scroller) return
    const next = edgeFades(scroller.scrollLeft, scroller.clientWidth, scroller.scrollWidth)
    setFades((before) => (before.left === next.left && before.right === next.right ? before : next))
  }, [])

  // Antes da pintura, para a aba aberta não aparecer primeiro fora da tela e depois pular para o meio.
  useLayoutEffect(() => {
    const scroller = view.current
    const tab = scroller?.querySelector<HTMLElement>('[aria-current="page"]')
    if (scroller && tab) scroller.scrollLeft = centeredScrollLeft(scroller, tab)
    measure()
  }, [current, measure])

  // A rolagem e qualquer mudança de tamanho (janela, fonte que chegou, nome que abriu) refazem o esmaecido.
  useEffect(() => {
    const scroller = view.current
    if (!scroller) return
    scroller.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (observer) for (const element of [scroller, ...scroller.children]) observer.observe(element)
    return () => {
      scroller.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [measure])

  return (
    <nav
      aria-label="Finanças"
      className="w-fit max-w-full shrink-0 self-start rounded-full border border-dock-border bg-dock text-dock-foreground shadow-lg shadow-black/20 backdrop-blur-md"
    >
      <div
        ref={view}
        data-more-left={fades.left || undefined}
        data-more-right={fades.right || undefined}
        className="finance-tabs overflow-x-auto rounded-full p-1"
      >
        {/* No celular, as abas encostam (o alvo de 44px já separa os ícones): assim as cinco cabem em 360px com o nome
            mais comprido aberto ("Planejamento"). */}
        <div ref={row} className="relative flex w-max gap-0 md:gap-1">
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
          {FINANCE_TABS.map(({ to, label, icon: Icon }, index) => {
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
                className={cn(TAB, open ? 'text-dock-pill-foreground' : 'text-dock-foreground hover:text-dock-active')}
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
                    className="block w-max whitespace-nowrap pl-1 md:pl-1.5"
                  >
                    {label}
                  </span>
                </span>
              </Link>
            )
          })}
        </div>
      </div>
    </nav>
  )
}
