import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'

import { cn } from '@/lib/utils'

import { activeDockItem, DOCK_ITEMS, navLinkTarget } from './nav-items'

const ITEM =
  'flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-full px-3 py-1 text-[0.7rem] font-semibold leading-none motion-press outline-none hover:text-dock-active focus-visible:ring-2 focus-visible:ring-dock-active'

/**
 * A barra flutuante, presa embaixo e centralizada. `children` é o lugar da lente: no computador fica dentro da pílula,
 * no fim; no celular, num botão redondo ao lado dela. Finanças fica acesa em todas as páginas de Finanças; em
 * Configurações, Usuários e páginas sem item, nada acende.
 */
export function Dock({ children }: { children?: ReactNode }) {
  const { pathname, search } = useLocation()
  const active = activeDockItem(pathname)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3">
      <div className="pointer-events-auto flex items-center gap-2 md:gap-1 md:rounded-full md:border md:border-dock-border md:bg-dock md:p-1.5 md:pr-2 md:shadow-lg md:shadow-black/20 md:backdrop-blur-md">
        <nav
          aria-label="Principal"
          className="flex items-center gap-1 text-dock-foreground max-md:rounded-full max-md:border max-md:border-dock-border max-md:bg-dock max-md:p-1.5 max-md:shadow-lg max-md:shadow-black/20 max-md:backdrop-blur-md"
        >
          {DOCK_ITEMS.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={navLinkTarget(to, pathname, search)}
              aria-current={to === active ? 'page' : undefined}
              className={cn(ITEM, to === active && 'text-dock-active')}
            >
              <Icon className="size-5" aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </div>
  )
}
