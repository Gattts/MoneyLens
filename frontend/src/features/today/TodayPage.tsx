import { PlusIcon, WalletCardsIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Amount } from '@/components/money-display'
import { SentenceSkeleton } from '@/components/page'
import { useLensDrawerOpen } from '@/components/layout/shell-context'
import { useAuth } from '@/features/auth/auth-context'
import { hasActiveCard } from '@/features/cards/pay-invoice'
import { PayInvoiceFlow } from '@/features/cards/PayInvoiceFlow'
import { BalanceDialog } from '@/features/dashboard/BalanceDialog'
import { InvoiceDatesForm } from '@/features/dashboard/InvoiceDatesForm'
import { endSentence } from '@/features/dashboard/leftover-labels'
import { usePendingRows } from '@/features/pending/usePendingRows'
import { QuickEntryField } from '@/features/quick-entry/QuickEntryField'
import { UnderstoodCard } from '@/features/quick-entry/UnderstoodCard'
import { useQuickEntry } from '@/features/quick-entry/useQuickEntry'
import { useSpeech } from '@/features/quick-entry/useSpeech'
import { VoiceNotice } from '@/features/quick-entry/VoiceNotice'
import type { TransactionFormValues } from '@/features/transactions/schema'
import { TransactionDialog } from '@/features/transactions/TransactionDialog'
import { monthOf, todayIso } from '@/lib/dates'
import { directionOf } from '@/lib/money'
import { isCoarsePointer } from '@/lib/pointer'
import { useCards, useInvoiceImports, useLeftover, useRefreshData } from '@/lib/queries'
import type { Card } from '@/lib/types'

import { formatTodayLine, greetingLine } from './greeting'
import { Cover } from './covers/Cover'
import { MoneyCard } from './MoneyCard'
import { TODAY_FOCUS } from './focus'
import { pendingNotices } from './today-notices'
import { TodayNotice } from './TodayNotice'
import { useNow } from './useNow'

/**
 * A Hoje: só o dia. À esquerda, a data, a saudação, a frase de quanto vai sobrar, um aviso de pendência, o campo de
 * lançar com uma frase e os atalhos; à direita (ou embaixo, abaixo de 1024px), o card Dinheiro. O meio fica livre
 * para a capa.
 */
export function TodayPage() {
  const { user } = useAuth()
  const lensDrawerOpen = useLensDrawerOpen()
  const now = useNow()
  const today = todayIso(now)
  const leftover = useLeftover()
  const cards = useCards()
  const imports = useInvoiceImports()
  const pending = usePendingRows(today)
  const refresh = useRefreshData()
  const [balanceOpen, setBalanceOpen] = useState(false)
  const [checking, setChecking] = useState<Card | null>(null)
  const [creating, setCreating] = useState(false)
  const [paying, setPaying] = useState(false)
  /** O rascunho do "Corrigir": a janela "Novo lançamento" começa dele. */
  const [draft, setDraft] = useState<TransactionFormValues>()
  const newEntry = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const entry = useQuickEntry(user.username)
  // A frase falada vai para a leitura como a escrita.
  const speech = useSpeech((text) => entry.submit(text), user.username)
  // Depois do último aviso e do card, o foco vai para o campo; na tela de toque, para "Novo lançamento", porque o
  // foco num campo abriria o teclado sem pedido.
  const after = isCoarsePointer() ? newEntry : field

  // Com o card na tela, o Esc o fecha mesmo com o foco fora do campo e dele (8.3), como na gaveta (useLensDrawer): quem
  // tratou o Esc antes (uma janela, o controle de um pedaço, o campo, o próprio card) marca o evento. O foco fica onde
  // a pessoa estava. Gravando, o card fica (o Esc é consumido); com a gaveta da lente aberta por cima, o Esc é dela.
  const latestEntry = useRef(entry)
  useEffect(() => {
    latestEntry.current = entry
  })
  const showingCard = entry.reading !== null
  useEffect(() => {
    if (!showingCard) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[data-lens-drawer]')) return
      const current = latestEntry.current
      if (!current.reading) return
      event.preventDefault()
      if (!current.saving) current.dismiss()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [showingCard])

  // A gaveta da lente aberta esconde o campo da Hoje: uma escuta dele em andamento para, senão a frase dita viraria um
  // card escondido, sem nenhum "ouvindo" à vista.
  const cancelSpeech = speech.cancel
  useEffect(() => {
    if (lensDrawerOpen) cancelSpeech()
  }, [lensDrawerOpen, cancelSpeech])

  // Virada do dia com a tela aberta: as somas e as listas passam para o dia novo, buscando de novo.
  const shownDay = useRef(today)
  useEffect(() => {
    if (shownDay.current === today) return
    shownDay.current = today
    void refresh()
  }, [today, refresh])

  // Os avisos só entram quando todas as respostas chegaram (com sucesso ou erro): assim eles não trocam de lugar. As
  // pendências esperam também os resumos do mês atual e do anterior (as fixas no cartão); o que falha conta como nada.
  const settled = !leftover.isPending && !cards.isPending && !imports.isPending && !pending.isPending
  const notices = settled
    ? pendingNotices({
        leftover: leftover.data,
        cards: cards.data,
        standbyCount: imports.data?.standby_count,
        pendingCount: pending.rows?.length ?? 0,
        today,
      })
    : []

  function sentence() {
    if (leftover.isPending) return <SentenceSkeleton />
    if (leftover.isError) return null
    if (!leftover.data.balance) {
      return (
        <button
          type="button"
          className={`self-start rounded-sm text-left text-lg font-medium text-foreground underline underline-offset-4 ${TODAY_FOCUS}`}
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
            afterLast={after}
          />
          {/* Com a gaveta da lente aberta (no celular), ela já tem o campo e o card: os da Hoje se escondem, sem perder
              a frase nem as correções, e voltam quando ela fecha. */}
          <div hidden={lensDrawerOpen} className="contents">
            <QuickEntryField entry={entry} variant="today" inputRef={field} speech={speech} />
            {entry.reading && (
              <UnderstoodCard
                key={entry.readingId}
                reading={entry.reading}
                hint={entry.hint}
                today={today}
                variant="today"
                onSaved={() => {
                  // Com uma frase nova já mandada, o foco fica onde a pessoa está.
                  if (entry.saved(entry.readingId)) after.current?.focus()
                }}
                onSaving={(saving) => entry.setSaving(entry.readingId, saving)}
                onCorrect={(values) => {
                  // O card fica por baixo da janela: cancelar a janela o devolve como estava, com as correções.
                  setDraft(values)
                  setCreating(true)
                }}
                onDismiss={() => {
                  entry.dismiss()
                  after.current?.focus()
                }}
              />
            )}
          </div>
          <div role="group" aria-label="Atalhos" className="flex flex-wrap gap-2">
            <button
              ref={newEntry}
              type="button"
              className={`today-chip inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium motion-press ${TODAY_FOCUS}`}
              onClick={() => {
                setDraft(undefined)
                setCreating(true)
              }}
            >
              <PlusIcon aria-hidden="true" className="size-4" />
              Novo lançamento
            </button>
            {hasActiveCard(cards.data) && (
              <button
                type="button"
                className={`today-chip inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium motion-press ${TODAY_FOCUS}`}
                onClick={() => setPaying(true)}
              >
                <WalletCardsIcon aria-hidden="true" className="size-4" />
                Pagar fatura
              </button>
            )}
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
      <TransactionDialog
        open={creating}
        onOpenChange={setCreating}
        month={monthOf(today)}
        draft={draft}
        onSaved={draft ? entry.clear : undefined}
      />
      <VoiceNotice speech={speech} />
      {paying && <PayInvoiceFlow today={today} onClose={() => setPaying(false)} />}
    </>
  )
}
