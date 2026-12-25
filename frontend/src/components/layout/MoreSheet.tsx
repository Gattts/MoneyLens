import type { RefObject } from 'react'
import { NavLink, useLocation } from 'react-router'

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useAuth } from '@/features/auth/auth-context'
import { cn } from '@/lib/utils'

import { NAV_ITEMS, navLinkTarget } from './nav-items'

/**
 * Tudo que não está na barra: no celular, uma folha que sobe de baixo; no computador, um painel acima da barra.
 * Metas aparece só no celular (no computador ela está na barra). Com menos movimento, aparece sem deslizar.
 */
export function MoreSheet({
  open,
  onOpenChange,
  returnFocusTo,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Para onde o foco volta quando a folha fecha (o botão Mais). Sem gatilho, o Radix o deixaria no body. */
  returnFocusTo?: RefObject<HTMLElement | null>
}) {
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  const items = NAV_ITEMS.filter((item) => item.placement !== 'dock' && (!item.adminOnly || user.is_admin))
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        onCloseAutoFocus={(event) => {
          if (!returnFocusTo?.current) return
          event.preventDefault()
          returnFocusTo.current.focus()
        }}
        className="gap-0 rounded-t-3xl pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none! md:mx-auto md:max-w-xl md:rounded-3xl md:border md:bottom-28!"
      >
        <SheetHeader>
          <SheetTitle>Tudo no MoneyLens</SheetTitle>
          <SheetDescription className="sr-only">As páginas que não estão na barra.</SheetDescription>
        </SheetHeader>
        <nav aria-label="Tudo no MoneyLens" className="grid grid-cols-3 gap-2 px-4 pb-4 sm:grid-cols-4">
          {items.map(({ to, label, icon: Icon, placement }) => (
            <NavLink
              key={to}
              to={navLinkTarget(to, pathname, search)}
              onClick={() => onOpenChange(false)}
              className={({ isActive }) =>
                cn(
                  'flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl p-2 text-center text-xs font-semibold motion-press outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                  placement === 'dock-desktop' && 'md:hidden',
                  isActive && 'bg-primary/10 text-primary',
                )
              }
            >
              <Icon className="size-6" aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  )
}
