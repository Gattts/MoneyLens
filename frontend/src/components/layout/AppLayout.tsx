import { Suspense, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router'

import { LoadingBlock } from '@/components/query-state'
import { AlertsProvider } from '@/features/limits/AlertsPanel'
import { useAlertToast } from '@/features/limits/useAlertToast'
import { TransactionDialog } from '@/features/transactions/TransactionDialog'
import { useMonthParam } from '@/hooks/usePeriodParams'
import { currentMonth } from '@/lib/dates'

import { Dock } from './Dock'
import { LensFan } from './LensFan'
import { MoreSheet } from './MoreSheet'
import { PAGES_WITH_MONTH } from './nav-items'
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
  // A folha do Mais não tem gatilho próprio (o botão mora na barra): ao fechar, o foco volta para ele por aqui.
  const moreButton = useRef<HTMLButtonElement>(null)
  const [newTransaction, setNewTransaction] = useState(false)
  // A URL muda na hora, mas a página antiga fica na tela até o código da nova chegar: `data-route` diz qual está
  // de fato aparecendo (os testes de ponta a ponta esperam por ela antes de clicar).
  const { pathname } = useLocation()
  // O lançamento da lente usa o mês da página, quando ela tem mês (como o "Novo lançamento" de Lançamentos).
  const [pageMonth] = useMonthParam()
  const month = PAGES_WITH_MONTH.has(pathname) ? pageMonth : currentMonth()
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
          {/* Um bloco por página: trocar de página o refaz e os blocos de dentro entram em sequência (index.css);
              trocar o mês (só o ?mes=) não. */}
          <div data-page key={pathname} className="flex flex-1 flex-col gap-6">
            <Outlet />
          </div>
        </Suspense>
      </main>
      <Dock moreOpen={moreOpen} onOpenMore={() => setMoreOpen(true)} moreRef={moreButton}>
        <LensFan onNewTransaction={() => setNewTransaction(true)} />
      </Dock>
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} returnFocusTo={moreButton} />
      <TransactionDialog open={newTransaction} onOpenChange={setNewTransaction} month={month} />
    </div>
  )
}
