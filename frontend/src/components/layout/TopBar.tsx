import { useLocation } from 'react-router'

import { Brand } from '@/components/brand'
import { HideValuesButton } from '@/components/HideValuesButton'
import { ThemeToggle } from '@/features/appearance/ThemeToggle'
import { AlertBell } from '@/features/limits/AlertBell'
import { cn } from '@/lib/utils'

import { MonthPill } from './MonthPill'
import { PAGES_WITH_MONTH } from './nav-items'
import { UserMenu } from './UserMenu'

/**
 * Presa no topo, com o fundo do app translúcido por trás. No computador: marca à esquerda, mês no centro e ícones à
 * direita. No celular, o claro/escuro mora no menu da conta e, com a pílula do mês, fica só a lupa da marca. Na Hoje,
 * ela rola com a página, sem fundo, borda nem desfoque, sem a pílula do mês (a Hoje não tem mês) e com as cores do
 * texto da capa (today-topbar).
 */
export function TopBar() {
  const { pathname } = useLocation()
  const withMonth = PAGES_WITH_MONTH.has(pathname)
  const today = pathname === '/'
  return (
    <header
      className={cn(
        'z-30',
        today ? 'today-topbar relative' : 'sticky top-0 border-b border-border/60 bg-background/75 backdrop-blur-md',
      )}
    >
      {/* A altura (h-14, 3,5rem) e a borda de 1px estão copiadas no AppToaster: mudou aqui, muda lá. */}
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-3 md:grid md:grid-cols-[1fr_auto_1fr] md:px-8">
        <div className="flex min-w-0 items-center">
          <Brand hideWordOnMobile={withMonth} />
        </div>
        <div className="flex min-w-0 flex-1 justify-center">{withMonth && <MonthPill />}</div>
        <div className="flex items-center justify-end gap-0.5">
          <HideValuesButton />
          <AlertBell />
          <span className="hidden md:inline-flex">
            <ThemeToggle />
          </span>
          <UserMenu />
        </div>
      </div>
    </header>
  )
}
