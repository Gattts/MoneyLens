import { Suspense, useState } from 'react'
import { Outlet, useLocation } from 'react-router'

import { LoadingBlock } from '@/components/query-state'
import { AlertsProvider } from '@/features/limits/AlertsPanel'
import { useAlertToast } from '@/features/limits/useAlertToast'

import { Dock } from './Dock'
import { MoreSheet } from './MoreSheet'
import { TopBar } from './TopBar'

export function AppLayout() {
  return (
    <AlertsProvider>
      <Shell />
    </AlertsProvider>
  )
}

function Shell() {
  const [moreOpen, setMoreOpen] = useState(false)
  // A URL muda na hora, mas a página antiga fica na tela até o código da nova chegar: `data-route` diz qual está
  // de fato aparecendo (os testes de ponta a ponta esperam por ela antes de clicar).
  const { pathname } = useLocation()
  useAlertToast()
  return (
    <div className="flex min-h-svh flex-col">
      <TopBar />
      {/* A folga embaixo deixa o fim de cada página acima da barra flutuante. */}
      <main
        data-route={pathname}
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom))] md:px-8 md:pt-8"
      >
        <Suspense fallback={<LoadingBlock rows={6} />}>
          <Outlet />
        </Suspense>
      </main>
      <Dock moreOpen={moreOpen} onOpenMore={() => setMoreOpen(true)} />
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} />
    </div>
  )
}
