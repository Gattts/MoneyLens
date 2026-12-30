import { useLocation } from 'react-router'

import { isFinancePath } from '@/components/layout/nav-items'
import { Toaster } from '@/components/ui/sonner'

// O aviso rápido para logo abaixo da navegação do alto, nunca por cima dela: com o mouse em cima, ele não some, e o
// clique não chegaria no que está embaixo. A barra do topo tem 3,5rem e 1px de borda. Nas páginas de Finanças vêm
// ainda o respiro de cima do conteúdo (1rem no celular, 2rem no computador) e a cápsula das abas, com 2,875rem (3,375rem
// no celular, onde cada aba tem 44px de altura). Os números são copiados do TopBar, do AppLayout e do FinanceTabs, que
// avisam de volta; o AppToaster.test.tsx e o e2e do celular reprovam quando eles se desencontram.
const TOP_BAR = '3.5rem + 1px'
const TABS = '2.875rem'
const TABS_PHONE = '3.375rem'

export function AppToaster() {
  const { pathname } = useLocation()
  const tabs = isFinancePath(pathname)
  return (
    <Toaster
      richColors
      position="top-center"
      offset={{ top: tabs ? `calc(${TOP_BAR} + 2rem + ${TABS} + 12px)` : 'calc(3.5rem + 12px)' }}
      mobileOffset={{ top: tabs ? `calc(${TOP_BAR} + 1rem + ${TABS_PHONE} + 8px)` : 'calc(3.5rem + 8px)' }}
    />
  )
}
