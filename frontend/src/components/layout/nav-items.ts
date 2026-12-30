import {
  CalendarRangeIcon,
  CreditCardIcon,
  FileTextIcon,
  GaugeIcon,
  HouseIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  ReceiptTextIcon,
  RepeatIcon,
  TagsIcon,
  TargetIcon,
  TrendingUpIcon,
  WalletIcon,
} from 'lucide-react'

import { isMonthText } from '@/lib/validation'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

/** A barra de baixo. Tarefas, Planner e Hábitos entram depois, nessa ordem, cada um com a sua página. */
export const DOCK_ITEMS: NavItem[] = [
  { to: '/', label: 'Hoje', icon: HouseIcon },
  { to: '/financas', label: 'Finanças', icon: WalletIcon },
  { to: '/metas', label: 'Metas', icon: TargetIcon },
]

/**
 * As abas de Finanças, no alto do conteúdo de cada página delas. Configurações e Usuários moram no menu da conta. Fixas
 * e Importar usam os ícones dos atalhos Fixa e Fatura da lente.
 */
export const FINANCE_TABS: NavItem[] = [
  { to: '/financas', label: 'Resumo', icon: LayoutDashboardIcon },
  { to: '/lancamentos', label: 'Lançamentos', icon: ReceiptTextIcon },
  { to: '/cartoes', label: 'Cartões', icon: CreditCardIcon },
  { to: '/fixas', label: 'Fixas', icon: RepeatIcon },
  { to: '/previsao', label: 'Previsão', icon: TrendingUpIcon },
  { to: '/tetos', label: 'Tetos', icon: GaugeIcon },
  { to: '/anual', label: 'Anual', icon: CalendarRangeIcon },
  { to: '/faturas', label: 'Importar', icon: FileTextIcon },
  { to: '/categorias', label: 'Categorias', icon: TagsIcon },
]

/** As páginas que mostram a pílula do mês; o mês escolhido acompanha a navegação entre elas. A Hoje não tem mês. */
export const PAGES_WITH_MONTH: ReadonlySet<string> = new Set(['/financas', '/lancamentos', '/tetos'])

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

/** A aba de Finanças que acende: a do caminho exato; uma importação aberta (/faturas/7) acende Importar. */
export function financeTabFor(pathname: string): string | null {
  if (pathname.startsWith('/faturas/')) return '/faturas'
  return FINANCE_TABS.find((tab) => tab.to === pathname)?.to ?? null
}

/** Se a página aberta é de Finanças (mostra as abas e acende Finanças na barra). */
export function isFinancePath(pathname: string): boolean {
  return financeTabFor(pathname) !== null
}

/** O item da barra que acende: Hoje só em `/`, Finanças em toda página de Finanças, Metas em `/metas`; nada no resto. */
export function activeDockItem(pathname: string): string | null {
  if (pathname === '/' || pathname === '/metas') return pathname
  return isFinancePath(pathname) ? '/financas' : null
}

/**
 * O endereço certo de um caminho: em minúsculas, com as barras repetidas juntadas e sem a barra no fim (menos a raiz).
 * As comparações daqui são exatas, e o roteador aceita /Lancamentos/ ou //financas sem acender aba nem item. Baixar
 * a caixa é seguro: nenhuma rota do app tem parâmetro que diferencia maiúsculas (o id das faturas é número).
 */
export function canonicalPath(pathname: string): string {
  const path = pathname.toLowerCase().replace(/\/{2,}/g, '/')
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
}
