import { useEffect, useId, useRef, useState } from 'react'

import { Amount } from '@/components/money-display'
import { Button } from '@/components/ui/button'
import { InvoiceDialog } from '@/features/cards/InvoiceDialog'
import { invoiceName, payInvoiceLabel } from '@/features/dashboard/leftover-labels'
import { RowText } from '@/features/pending/PendingRowItems'
import { signedCents } from '@/features/pending/pending-rows'
import { ConfirmFixa } from '@/features/recurring/ConfirmFixa'
import type { ConfirmFixaState } from '@/features/recurring/useConfirmFixa'
import { formatDayMonth, formatWeekdayDayMonth } from '@/lib/dates'
import { entryTone } from '@/lib/money'
import type { Card, Transaction } from '@/lib/types'

import type { Bill } from './calendar'

// No celular, alvo de toque de pelo menos 44px (spec 8.11): os botões crescem até 44px de altura.
const TOUCH = 'max-md:min-h-11'

/** O detalhe de uma conta do dia: a fixa atrasada diz para quando era; a fatura diz se venceu ou quando vence. */
function billDetail(bill: Bill, day: string): string {
  if (bill.kind === 'fixa') return bill.overdue ? `era para ${formatDayMonth(day)}` : 'a confirmar'
  if (!bill.overdue) return `vence ${formatDayMonth(day)}`
  const state = bill.invoice.status === 'partially_paid' ? 'paga em parte' : 'sem pagamento registrado'
  return `venceu em ${formatDayMonth(day)}, ${state}`
}

/**
 * O dia escolhido no calendário: os lançamentos dele e as contas dele, com os mesmos "Confirmar" e "Marcar como paga"
 * das Pendências. O `confirming` é o do Resumo inteiro.
 */
export function DayPanel({
  day,
  entries,
  bills,
  confirming,
}: {
  day: string
  entries: Transaction[]
  bills: Bill[]
  confirming: ConfirmFixaState
}) {
  const heading = useId()
  const entriesHeading = useId()
  const billsHeading = useId()
  const [paying, setPaying] = useState<{ card: Card; month: string } | null>(null)
  // O botão que abriu a janela da fatura: ao fechar, o foco volta para ele (`returnFocusTo`). Se ele saiu da tela (a
  // fatura foi paga), o foco volta a quem o tinha quando a janela abriu, se ainda estiver na tela; se não, vai para o
  // título do dia, como depois de confirmar.
  const payer = useRef<HTMLElement | null>(null)
  // Confirmar tira a linha da lista, e o foco do teclado cairia no body. Quando a lista nova chega, ele vai para o
  // título do dia, como nas Pendências; só se o foco se perdeu.
  const title = useRef<HTMLHeadingElement>(null)
  const refocus = useRef(false)
  useEffect(() => {
    if (!refocus.current || confirming.pending) return
    refocus.current = false
    if (document.activeElement && document.activeElement !== document.body) return
    title.current?.focus()
  })

  return (
    <section aria-labelledby={heading} className="flex min-w-0 flex-col gap-3">
      <h3 ref={title} id={heading} tabIndex={-1} className="text-sm font-semibold">
        {formatWeekdayDayMonth(day)}
      </h3>
      {entries.length === 0 && bills.length === 0 && <p className="text-sm text-muted-foreground">Nada neste dia.</p>}
      {entries.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 id={entriesHeading} className="text-xs font-medium text-muted-foreground">
            Lançamentos
          </h4>
          <ul aria-labelledby={entriesHeading} className="flex flex-col divide-y">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere]">{entry.description}</span>
                <Amount cents={entry.amount_cents} tone={entryTone(entry)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {bills.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 id={billsHeading} className="text-xs font-medium text-muted-foreground">
            Contas
          </h4>
          <ul aria-labelledby={billsHeading} className="flex flex-col divide-y">
            {bills.map((bill) => {
              if (bill.kind === 'fixa') {
                const { occurrence } = bill
                return (
                  <li key={bill.key} className="flex flex-col gap-2 py-2.5">
                    <RowText
                      name={occurrence.description}
                      detail={billDetail(bill, day)}
                      cents={signedCents(occurrence)}
                      tone={entryTone(occurrence)}
                    />
                    <span className="self-start">
                      <ConfirmFixa
                        name={occurrence.description}
                        scheduled={occurrence.date}
                        kind={occurrence.kind}
                        askDate={occurrence.payment_method !== 'credit_card'}
                        disabled={confirming.pending}
                        controlClassName={TOUCH}
                        onConfirm={(date) => {
                          refocus.current = true
                          void confirming.confirm(
                            { ruleId: occurrence.rule_id, name: occurrence.description, scheduled: occurrence.date },
                            date,
                          )
                        }}
                      />
                    </span>
                  </li>
                )
              }
              return (
                <li key={bill.key} className="flex flex-col gap-2 py-2.5">
                  <RowText
                    name={invoiceName(bill.card.name, bill.card.paid_by_other)}
                    detail={billDetail(bill, day)}
                    cents={-bill.invoice.remaining_cents}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className={`self-start ${TOUCH}`}
                    aria-label={payInvoiceLabel(bill.card.name, bill.card.paid_by_other)}
                    onClick={(event) => {
                      payer.current = event.currentTarget
                      setPaying({ card: bill.card, month: bill.invoice.month })
                    }}
                  >
                    Marcar como paga
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {paying && (
        <InvoiceDialog
          card={paying.card}
          month={paying.month}
          returnFocusTo={payer}
          onClose={() => {
            if (!payer.current?.isConnected) refocus.current = true
            setPaying(null)
          }}
        />
      )}
    </section>
  )
}
