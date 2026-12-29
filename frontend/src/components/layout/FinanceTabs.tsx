import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { cn } from '@/lib/utils'

import { FINANCE_TABS, financeTabFor, navLinkTarget } from './nav-items'
import { centeredScrollLeft, edgeFades } from './tabs-scroll'

// No celular, cada aba tem pelo menos 44px de altura, o alvo de toque da spec (8.11). A altura da barra (2,625rem;
// 3,25rem no celular) está copiada no AppToaster: mudou aqui, muda lá.
const TAB =
  'shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-semibold motion-press outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:inline-flex max-md:min-h-11 max-md:items-center'

/**
 * As abas de Finanças, no alto do conteúdo. Quando não cabem, a linha rola para o lado dentro dela mesma, sem barra de
 * rolagem à mostra, e um esmaecido na borda avisa que há mais abas daquele lado (o CSS mora no index.css). Ao chegar,
 * a aba aberta já aparece, centralizada quando dá, sem animação. A barra rola junto com a página.
 */
export function FinanceTabs() {
  const { pathname, search } = useLocation()
  const current = financeTabFor(pathname)
  const nav = useRef<HTMLElement>(null)
  const [fades, setFades] = useState({ left: false, right: false })

  const measure = useCallback(() => {
    const view = nav.current
    if (!view) return
    const next = edgeFades(view.scrollLeft, view.clientWidth, view.scrollWidth)
    setFades((before) => (before.left === next.left && before.right === next.right ? before : next))
  }, [])

  // Antes da pintura, para a aba aberta não aparecer primeiro fora da tela e depois pular para o meio.
  useLayoutEffect(() => {
    const view = nav.current
    const tab = view?.querySelector<HTMLElement>('[aria-current="page"]')
    if (view && tab) view.scrollLeft = centeredScrollLeft(view, tab)
    measure()
  }, [current, measure])

  // A rolagem e qualquer mudança de tamanho (janela, fonte que chegou e alargou as abas) refazem o esmaecido.
  useEffect(() => {
    const view = nav.current
    if (!view) return
    view.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (observer) for (const element of [view, ...view.children]) observer.observe(element)
    return () => {
      view.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [measure])

  return (
    <nav
      ref={nav}
      aria-label="Finanças"
      data-more-left={fades.left || undefined}
      data-more-right={fades.right || undefined}
      className="finance-tabs relative -mx-1 flex shrink-0 gap-1 overflow-x-auto p-1"
    >
      {FINANCE_TABS.map((tab) => {
        const open = tab.to === current
        return (
          <Link
            key={tab.to}
            to={navLinkTarget(tab.to, pathname, search)}
            aria-current={open ? 'page' : undefined}
            className={cn(
              TAB,
              open
                ? 'border-border bg-card text-card-foreground shadow-sm'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
