import { useState } from 'react'
import { Link } from 'react-router'

import { FormDialog } from '@/components/FormDialog'
import { LoadingBlock, QueryError } from '@/components/query-state'
import { Skeleton } from '@/components/ui/skeleton'
import { isOverdueInvoice, itemName } from '@/features/dashboard/leftover-labels'
import { RowText } from '@/features/pending/PendingRowItems'
import { invoiceDetail } from '@/features/pending/pending-rows'
import { formatDayMonth, formatMonthName } from '@/lib/dates'
import { useCards, useInvoice, useLeftover } from '@/lib/queries'
import type { Card, LeftoverItem } from '@/lib/types'

import { InvoiceDialog } from './InvoiceDialog'
import { payableInvoices } from './pay-invoice'

interface Payable {
  item: LeftoverItem
  card: Card
  month: string
}

type Choice = { card: Card; month: string }

const ROW =
  '-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50'
const LINK =
  'inline-flex min-h-11 items-center self-start rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-9'

/** Cada fatura a pagar com o cartão dela (a lista de cartões traz também os arquivados). */
function withCards(items: LeftoverItem[], cards: Card[]): Payable[] {
  return items.flatMap((item) => {
    const card = cards.find((candidate) => candidate.id === item.card_id)
    return card && item.invoice_month ? [{ item, card, month: item.invoice_month }] : []
  })
}

/**
 * Uma linha de "Qual fatura?". Como no card Dinheiro, a data impressa vem da própria fatura (que costuma estar na
 * memória da Hoje), e a linha é um esqueleto até ela chegar, para o texto não trocar na frente da pessoa.
 */
function PayableRow({ payable, today, onChoose }: { payable: Payable; today: string; onChoose: () => void }) {
  const { item, card, month } = payable
  const invoice = useInvoice(card.id, { month })
  if (invoice.isPending) {
    return (
      <li className="py-2.5">
        <Skeleton className="h-9 w-full" />
      </li>
    )
  }
  return (
    <li>
      <button type="button" className={ROW} onClick={onChoose}>
        <RowText
          name={`${itemName(item)} de ${formatMonthName(month, today)}`}
          detail={invoiceDetail(
            { kind: isOverdueInvoice(item) ? 'overdue' : 'upcoming', item },
            invoice.data?.shown_due_date ?? null,
          )}
          cents={item.amount_cents}
        />
      </button>
    </li>
  )
}

/**
 * O "Pagar fatura": com uma fatura a pagar, abre a janela dela; com várias, pergunta qual; sem nenhuma, diz até
 * quando olhou. Os dados são os da frase de quanto sobra, que a Hoje já carrega (pelo leque, carregam ao tocar).
 */
export function PayInvoiceFlow({ today, onClose }: { today: string; onClose: () => void }) {
  const leftover = useLeftover()
  const cards = useCards()
  const [chosen, setChosen] = useState<Choice | null>(null)
  const payables = leftover.data && cards.data ? withCards(payableInvoices(leftover.data, today), cards.data) : []
  // Com uma fatura só, ela já começa escolhida assim que os dados chegam, uma vez: depois de pagar, os dados voltam
  // sem ela, e a janela que está aberta não pode sumir.
  const [decided, setDecided] = useState(false)
  if (!decided && leftover.data && cards.data) {
    setDecided(true)
    if (payables.length === 1) setChosen({ card: payables[0].card, month: payables[0].month })
  }

  if (chosen) return <InvoiceDialog card={chosen.card} month={chosen.month} onClose={onClose} />

  function body() {
    if (leftover.isError || cards.isError) {
      return (
        <QueryError
          error={leftover.error ?? cards.error}
          onRetry={() => {
            if (leftover.isError) void leftover.refetch()
            if (cards.isError) void cards.refetch()
          }}
        />
      )
    }
    if (!leftover.data || !cards.data) return <LoadingBlock rows={3} />
    if (payables.length === 0) {
      return (
        <div className="flex flex-col gap-1">
          <p className="text-sm">Nenhuma fatura para pagar até {formatDayMonth(leftover.data.horizon)}.</p>
          {/* A janela é do Shell em outras páginas: ir para Cartões também a fecha. */}
          <Link to="/cartoes" className={LINK} onClick={onClose}>
            Ver cartões
          </Link>
        </div>
      )
    }
    return (
      <ul className="flex flex-col divide-y">
        {payables.map((payable) => (
          <PayableRow
            key={`${payable.card.id}:${payable.month}`}
            payable={payable}
            today={today}
            onChoose={() => setChosen({ card: payable.card, month: payable.month })}
          />
        ))}
      </ul>
    )
  }

  return (
    <FormDialog open onOpenChange={(open) => !open && onClose()} title="Qual fatura?">
      {body()}
    </FormDialog>
  )
}
