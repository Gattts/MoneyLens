import { LayoutGridIcon } from 'lucide-react'
import type { ReactNode, Ref } from 'react'
import { NavLink, useLocation } from 'react-router'

import { cn } from '@/lib/utils'

import { NAV_ITEMS, navLinkTarget, placementOf } from './nav-items'

const ITEM =
  'flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-full px-3 py-1 text-[0.7rem] font-semibold leading-none motion-press outline-none hover:text-dock-active focus-visible:ring-2 focus-visible:ring-dock-active'

/**
 * A barra flutuante, presa embaixo e centralizada. `children` é o lugar da lente: no computador fica dentro da pílula,
 * no fim; no celular, num botão redondo ao lado dela. O Mais fica ativo quando a página aberta mora nele, e no celular
 * também quando ela mora na barra só no computador (Metas).
 */
export function Dock({
  moreOpen,
  onOpenMore,
  moreRef,
  children,
}: {
  moreOpen: boolean
  onOpenMore: () => void
  /** O botão Mais, para a folha devolver o foco a ele quando fecha. */
  moreRef?: Ref<HTMLButtonElement>
  children?: ReactNode
}) {
  const { pathname, search } = useLocation()
  const placement = placementOf(pathname)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3">
      <div className="pointer-events-auto flex items-center gap-2 md:gap-1 md:rounded-full md:border md:border-dock-border md:bg-dock md:p-1.5 md:pr-2 md:shadow-lg md:shadow-black/20 md:backdrop-blur-md">
        <nav
          aria-label="Principal"
          className="flex items-center gap-1 text-dock-foreground max-md:rounded-full max-md:border max-md:border-dock-border max-md:bg-dock max-md:p-1.5 max-md:shadow-lg max-md:shadow-black/20 max-md:backdrop-blur-md"
        >
          {NAV_ITEMS.filter((item) => item.placement !== 'more').map(({ to, label, icon: Icon, placement: where }) => (
            <NavLink
              key={to}
              to={navLinkTarget(to, pathname, search)}
              end={to === '/'}
              className={({ isActive }) =>
                cn(ITEM, where === 'dock-desktop' && 'hidden md:flex', isActive && 'text-dock-active')
              }
            >
              <Icon className="size-5" aria-hidden />
              {label}
            </NavLink>
          ))}
          <button
            ref={moreRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            data-active={placement === 'more' || undefined}
            onClick={onOpenMore}
            className={cn(
              ITEM,
              placement === 'more' && 'text-dock-active',
              placement === 'dock-desktop' && 'max-md:text-dock-active',
            )}
          >
            <LayoutGridIcon className="size-5" aria-hidden />
            Mais
          </button>
        </nav>
        {children}
      </div>
    </div>
  )
}
