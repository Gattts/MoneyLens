import { PlusIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Amount } from '@/components/money-display'
import { SentenceSkeleton } from '@/components/page'
import { useAuth } from '@/features/auth/auth-context'
import { BalanceDialog } from '@/features/dashboard/BalanceDialog'
import { InvoiceDatesForm } from '@/features/dashboard/InvoiceDatesForm'
import { endSentence } from '@/features/dashboard/leftover-labels'
import { TransactionDialog } from '@/features/transactions/TransactionDialog'
import { monthOf, todayIso } from '@/lib/dates'
import { directionOf } from '@/lib/money'
import { useCards, useInvoiceImports, useLeftover, useRefreshData } from '@/lib/queries'
import type { Card } from '@/lib/types'

import { formatTodayLine, greetingLine } from './greeting'
import { Cover } from './covers/Cover'
import { MoneyCard } from './MoneyCard'
import { pendingNotices } from './today-notices'
import { TodayNotice } from './TodayNotice'
import { useNow } from './useNow'

const FOCUS_RING = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * A Hoje: só o dia. À esquerda, a data, a saudação, a frase de quanto vai sobrar, um aviso de pendência e os atalhos;
 * à direita (ou embaixo, abaixo de 1024px), o card Dinheiro. O meio fica livre para a capa.
 */
export function TodayPage() {
  const { user } = useAuth()
  const now = useNow()
  const today = todayIso(now)
  const leftover = useLeftover()
  const cards = useCards()
  const imports = useInvoiceImports()
  const refresh = useRefreshData()
  const [balanceOpen, setBalanceOpen] = useState(false)
  const [checking, setChecking] = useState<Card | null>(null)
  const [creating, setCreating] = useState(false)
  const newEntry = useRef<HTMLButtonElement>(null)

  // Virada do dia com a tela aberta: as somas e as listas passam para o dia novo, buscando de novo.
  const shownDay = useRef(today)
  useEffect(() => {
    if (shownDay.current === today) return
    shownDay.current = today
    void refresh()
  }, [today, refresh])

  // Os avisos só entram quando as três respostas chegaram (com sucesso ou erro): assim eles não trocam de lugar.
  const settled = !leftover.isPending && !cards.isPending && !imports.isPending
  const notices = settled
    ? pendingNotices({ leftover: leftover.data, cards: cards.data, standbyCount: imports.data?.standby_count })
    : []

  function sentence() {
    if (leftover.isPending) return <SentenceSkeleton />
    if (leftover.isError) return null
    if (!leftover.data.balance) {
      return (
        <button
          type="button"
          className={`self-start rounded-sm text-left text-lg font-medium text-foreground underline underline-offset-4 ${FOCUS_RING}`}
          onClick={() => setBalanceOpen(true)}
        >
          Informe o saldo para ver quanto vai sobrar.
        </button>
      )
    }
    const end = endSentence(leftover.data)
    if (!end) return null
    return (
      <p className="text-lg font-medium">
        {end.before}
        <Amount cents={end.cents} tone={end.danger ? 'expense' : directionOf(end.cents)} spoken={false} />
        {end.after}
      </p>
    )
  }

  return (
    <>
      <Cover />
      {/* Numa coluna, a raposa e o trenó da capa ficam no quarto de baixo da tela (spec 8.9): a folga a mais deixa o
          fim da página acima deles, mesmo com o card Dinheiro cheio. */}
      <div className="grid gap-6 max-lg:pb-[max(0px,calc(25dvh_-_6rem))] lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)_21.25rem] lg:items-start">
        <section className="today-column flex min-w-0 max-w-[25rem] flex-col gap-4 lg:pt-[max(0px,calc(20vh_-_5.5rem))]">
          <p className="text-sm font-medium text-muted-foreground">{formatTodayLine(now)}</p>
          <h1 className="text-3xl font-semibold tracking-tight [overflow-wrap:anywhere] md:text-4xl">
            {greetingLine(now, user.username)}
          </h1>
          {sentence()}
          <TodayNotice
            notices={notices}
            username={user.username}
            today={today}
            onAction={(action) => (action.kind === 'balance' ? setBalanceOpen(true) : setChecking(action.card))}
            afterLast={newEntry}
          />
          <div role="group" aria-label="Atalhos" className="flex flex-wrap gap-2">
            <button
              ref={newEntry}
              type="button"
              className={`today-chip inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium motion-press ${FOCUS_RING}`}
              onClick={() => setCreating(true)}
            >
              <PlusIcon aria-hidden="true" className="size-4" />
              Novo lançamento
            </button>
          </div>
        </section>
        <div className="min-w-0 max-w-[25rem] lg:col-start-3 lg:max-w-none">
          <MoneyCard today={today} onOpenBalance={() => setBalanceOpen(true)} />
        </div>
      </div>
      {balanceOpen && leftover.data && <BalanceDialog leftover={leftover.data} onClose={() => setBalanceOpen(false)} />}
      {checking && (
        <InvoiceDatesForm card={checking} invoice={checking.current_invoice} onDone={() => setChecking(null)} />
      )}
      <TransactionDialog open={creating} onOpenChange={setCreating} month={monthOf(today)} />
    </>
  )
}
