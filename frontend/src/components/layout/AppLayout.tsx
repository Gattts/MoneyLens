import { Suspense, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'

import { LoadingBlock } from '@/components/query-state'
import { AlertsProvider } from '@/features/limits/AlertsPanel'
import { useAlertToast } from '@/features/limits/useAlertToast'
import { hasActiveCard } from '@/features/cards/pay-invoice'
import { PayInvoiceFlow } from '@/features/cards/PayInvoiceFlow'
import { TransactionDialog } from '@/features/transactions/TransactionDialog'
import { useMonthParam } from '@/hooks/usePeriodParams'
import { currentMonth, todayIso } from '@/lib/dates'
import { useCards } from '@/lib/queries'

import { Dock } from './Dock'
import { FinanceTabs } from './FinanceTabs'
import { LensFan } from './LensFan'
import { canonicalPath, isFinancePath, PAGES_WITH_MONTH } from './nav-items'
import { TopBar } from './TopBar'

export function AppLayout() {
  return (
    <AlertsProvider>
      <Shell />
    </AlertsProvider>
  )
}

function Shell() {
  const [newTransaction, setNewTransaction] = useState(false)
  const [paying, setPaying] = useState(false)
  // O "Pagar fatura" do leque só para quem tem um cartão ativo.
  const cards = useCards()
  // A URL muda na hora, mas a página antiga fica na tela até o código da nova chegar: `data-route` diz qual está
  // de fato aparecendo (os testes de ponta a ponta esperam por ela antes de clicar).
  const { pathname, search, hash } = useLocation()
  // O lançamento da lente usa o mês da página, quando ela tem mês (como o "Novo lançamento" de Lançamentos).
  const [pageMonth] = useMonthParam()
  const month = PAGES_WITH_MONTH.has(pathname) ? pageMonth : currentMonth()
  // Na Hoje, a contagem do sino de quando a sessão começa espera a primeira página fora dela (useAlertToast).
  useAlertToast(canonicalPath(pathname) === '/')
  // /Lancamentos/ ou //financas abrem a página certa, mas sem abas nem item aceso: troca pelo endereço certo.
  const canonical = canonicalPath(pathname)
  if (canonical !== pathname) return <Navigate replace to={{ pathname: canonical, search, hash }} />
  return (
    <div className="flex min-h-svh flex-col">
      <TopBar />
      {/* A folga embaixo deixa o fim de cada página acima da barra flutuante. O respiro de cima (pt-4, md:pt-8) está
          copiado no AppToaster: mudou aqui, muda lá. */}
      <main
        data-route={pathname}
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom))] md:px-8 md:pt-8"
      >
        {/* Fora do bloco da página: trocar de aba não refaz a barra, que só rola até a aba nova. */}
        {isFinancePath(pathname) && <FinanceTabs />}
        <Suspense fallback={<LoadingBlock rows={6} />}>
          {/* Um bloco por página: trocar de página o refaz e os blocos de dentro entram em sequência (index.css);
              trocar o mês (só o ?mes=) não. */}
          <div data-page key={pathname} className="flex flex-1 flex-col gap-6">
            <Outlet />
          </div>
        </Suspense>
      </main>
      <Dock>
        <LensFan
          onNewTransaction={() => setNewTransaction(true)}
          onPayInvoice={hasActiveCard(cards.data) ? () => setPaying(true) : undefined}
        />
      </Dock>
      <TransactionDialog open={newTransaction} onOpenChange={setNewTransaction} month={month} />
      {paying && <PayInvoiceFlow today={todayIso()} onClose={() => setPaying(false)} />}
    </div>
  )
}
