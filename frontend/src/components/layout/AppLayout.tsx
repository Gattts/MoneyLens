import { Suspense, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'

import { LoadingBlock } from '@/components/query-state'
import { AlertsProvider } from '@/features/limits/AlertsPanel'
import { useAlertToast } from '@/features/limits/useAlertToast'
import { hasActiveCard } from '@/features/cards/pay-invoice'
import { PayInvoiceFlow } from '@/features/cards/PayInvoiceFlow'
import { QuickEntryField, QuickEntryMessages } from '@/features/quick-entry/QuickEntryField'
import { UnderstoodCard } from '@/features/quick-entry/UnderstoodCard'
import { VoiceNotice } from '@/features/quick-entry/VoiceNotice'
import type { TransactionFormValues } from '@/features/transactions/schema'
import { TransactionDialog } from '@/features/transactions/TransactionDialog'
import { useMonthParam } from '@/hooks/usePeriodParams'
import { currentMonth, todayIso } from '@/lib/dates'
import { isCoarsePointer } from '@/lib/pointer'
import { useCards } from '@/lib/queries'

import { Dock } from './Dock'
import { FinanceTabs } from './FinanceTabs'
import { LensFan } from './LensFan'
import { canonicalPath, isFinancePath, PAGES_WITH_MONTH } from './nav-items'
import type { ShellContext } from './shell-context'
import { TopBar } from './TopBar'
import { useKeyboardInset } from './useKeyboardInset'
import { useLensDrawer } from './useLensDrawer'

/** Os avisos do campo da gaveta, acima da barra, com a mesma caixa do card da gaveta (a sombra é da Dock). */
const DRAWER_MESSAGES = 'rounded-2xl border bg-popover p-4 text-popover-foreground'

export function AppLayout() {
  return (
    <AlertsProvider>
      <Shell />
    </AlertsProvider>
  )
}

function Shell() {
  const [newTransaction, setNewTransaction] = useState(false)
  /** O rascunho do "Corrigir" da gaveta: a janela "Novo lançamento" começa dele. */
  const [draft, setDraft] = useState<TransactionFormValues>()
  const [paying, setPaying] = useState(false)
  // A gaveta da lente, no celular: o campo de frase na barra, que sobe com o teclado.
  const drawer = useLensDrawer()
  const { entry, speech } = drawer
  const inset = useKeyboardInset(drawer.open)
  const drawerField = useRef<HTMLInputElement>(null)
  // O "Pagar fatura" do leque só para quem tem um cartão ativo.
  const cards = useCards()
  // A URL muda na hora, mas a página antiga fica na tela até o código da nova chegar: `data-route` diz qual está
  // de fato aparecendo (os testes de ponta a ponta esperam por ela antes de clicar).
  const { pathname, search, hash } = useLocation()
  // O lançamento da lente usa o mês da página, quando ela tem mês (como o "Novo lançamento" de Lançamentos).
  const [pageMonth] = useMonthParam()
  const month = PAGES_WITH_MONTH.has(pathname) ? pageMonth : currentMonth()
  // Na Hoje, a contagem do sino de quando a sessão começa espera a primeira página fora dela; na chegada pelo "Ver
  // pendências" da Hoje (o #pendencias), ela não aparece (useAlertToast).
  useAlertToast(canonicalPath(pathname) === '/', hash === '#pendencias')
  // /Lancamentos/ ou //financas abrem a página certa, mas sem abas nem item aceso: troca pelo endereço certo.
  const canonical = canonicalPath(pathname)
  if (canonical !== pathname) return <Navigate replace to={{ pathname: canonical, search, hash }} />

  // Fechar o card: o foco vai para o campo; na tela de toque, para a lente, porque o foco num campo abriria o teclado.
  function afterCard() {
    if (isCoarsePointer()) drawer.lensRef.current?.focus()
    else drawerField.current?.focus()
  }
  const card = entry.reading ? (
    <UnderstoodCard
      key={entry.readingId}
      reading={entry.reading}
      hint={entry.hint}
      today={todayIso()}
      variant="dock"
      onSaved={() => {
        // A gaveta só fecha se este card ainda estava nela: fechada e aberta de novo no meio, ela é de outra frase.
        if (entry.saved(entry.readingId)) drawer.close({ focusLens: true })
      }}
      onSaving={(saving) => entry.setSaving(entry.readingId, saving)}
      onCorrect={(values) => {
        // A gaveta fica aberta por baixo da janela (um toque nela não fecha a gaveta): cancelar a janela devolve o card
        // como estava, com as correções.
        setDraft(values)
        setNewTransaction(true)
      }}
      onDismiss={() => {
        entry.dismiss()
        afterCard()
      }}
    />
  ) : (
    <QuickEntryMessages entry={entry} speech={speech} className={DRAWER_MESSAGES} />
  )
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
            <Outlet context={{ lensDrawerOpen: drawer.open } satisfies ShellContext} />
          </div>
        </Suspense>
      </main>
      <Dock
        drawer={
          drawer.open
            ? {
                field: <QuickEntryField entry={entry} variant="dock" inputRef={drawerField} speech={speech} />,
                card,
                inset,
              }
            : undefined
        }
      >
        <LensFan
          lensRef={drawer.lensRef}
          drawer={{
            open: drawer.open,
            voice: speech.supported,
            onOpen: drawer.openDrawer,
            onClose: () => drawer.close(),
            onRelease: speech.release,
          }}
          onNewTransaction={() => {
            setDraft(undefined)
            setNewTransaction(true)
          }}
          onPayInvoice={hasActiveCard(cards.data) ? () => setPaying(true) : undefined}
        />
      </Dock>
      <TransactionDialog
        open={newTransaction}
        onOpenChange={setNewTransaction}
        month={month}
        draft={draft}
        onSaved={
          draft
            ? () => {
                // Gravado pela janela: a frase sai do campo, e a gaveta fecha como depois do Salvar do card.
                entry.clear()
                if (drawer.open) drawer.close({ focusLens: true })
              }
            : undefined
        }
      />
      <VoiceNotice speech={speech} />
      {paying && <PayInvoiceFlow today={todayIso()} onClose={() => setPaying(false)} />}
    </div>
  )
}
