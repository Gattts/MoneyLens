import {
  ArrowLeftRightIcon,
  CalendarRangeIcon,
  CreditCardIcon,
  FileTextIcon,
  GaugeIcon,
  HouseIcon,
  type LucideIcon,
  RepeatIcon,
  SettingsIcon,
  TagsIcon,
  TargetIcon,
  TrendingUpIcon,
  UsersIcon,
} from 'lucide-react'

import { isMonthText } from '@/lib/validation'

/** Onde o item mora: na barra sempre, na barra só no computador (no celular vai para o Mais) ou no Mais. */
export type NavPlacement = 'dock' | 'dock-desktop' | 'more'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  placement: NavPlacement
  adminOnly?: boolean
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Início', icon: HouseIcon, placement: 'dock' },
  { to: '/lancamentos', label: 'Lançamentos', icon: ArrowLeftRightIcon, placement: 'dock' },
  { to: '/cartoes', label: 'Cartões', icon: CreditCardIcon, placement: 'dock' },
  { to: '/metas', label: 'Metas', icon: TargetIcon, placement: 'dock-desktop' },
  { to: '/fixas', label: 'Fixas', icon: RepeatIcon, placement: 'more' },
  { to: '/faturas', label: 'Importar', icon: FileTextIcon, placement: 'more' },
  { to: '/tetos', label: 'Tetos', icon: GaugeIcon, placement: 'more' },
  { to: '/categorias', label: 'Categorias', icon: TagsIcon, placement: 'more' },
  { to: '/previsao', label: 'Previsão', icon: TrendingUpIcon, placement: 'more' },
  { to: '/anual', label: 'Balanço anual', icon: CalendarRangeIcon, placement: 'more' },
  { to: '/configuracoes', label: 'Configurações', icon: SettingsIcon, placement: 'more' },
  { to: '/usuarios', label: 'Usuários', icon: UsersIcon, placement: 'more', adminOnly: true },
]

/** As páginas que mostram a pílula do mês; o mês escolhido acompanha a navegação entre elas. */
export const PAGES_WITH_MONTH: ReadonlySet<string> = new Set(['/', '/lancamentos', '/tetos'])

/** O destino de um link: leva o ?mes= (válido) só quando a página atual e o destino têm mês. */
export function navLinkTarget(
  to: string,
  currentPathname: string,
  currentSearch: string,
): { pathname: string; search: string } {
  const month = new URLSearchParams(currentSearch).get('mes') ?? ''
  const carry = PAGES_WITH_MONTH.has(currentPathname) && PAGES_WITH_MONTH.has(to) && isMonthText(month)
  return { pathname: to, search: carry ? `?mes=${month}` : '' }
}

/** Onde mora a página aberta; uma subpágina conta como a página de cima (/faturas/7 mora no Mais). */
export function placementOf(pathname: string): NavPlacement | null {
  const item = NAV_ITEMS.find(({ to }) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`),
  )
  return item?.placement ?? null
}
