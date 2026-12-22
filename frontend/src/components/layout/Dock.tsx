import { LayoutGridIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'

import { cn } from '@/lib/utils'

import { NAV_ITEMS, navLinkTarget, placementOf } from './nav-items'

const ITEM =
  'flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-full px-3 py-1 text-[0.7rem] font-semibold leading-none transition-colors outline-none hover:text-dock-active focus-visible:ring-2 focus-visible:ring-dock-active'

/**
 * A barra flutuante, presa embaixo e centralizada. `children` fica no fim dela (o lugar da lente). O Mais fica ativo
 * quando a página aberta mora nele, e no celular também quando ela mora na barra só no computador (Metas).
 */
export function Dock({
  moreOpen,
  onOpenMore,
  children,
}: {
  moreOpen: boolean
  onOpenMore: () => void
  children?: ReactNode
}) {
  const { pathname, search } = useLocation()
  const placement = placementOf(pathname)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3">
      <div className="pointer-events-auto flex items-center gap-2">
        <nav
          aria-label="Principal"
          className="flex items-center gap-1 rounded-full border border-dock-border bg-dock p-1.5 text-dock-foreground shadow-lg shadow-black/20"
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
