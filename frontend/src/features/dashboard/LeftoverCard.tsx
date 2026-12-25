import { useState } from 'react'
import { toast } from 'sonner'

import { Amount, MaskedText } from '@/components/money-display'
import { SectionCard } from '@/components/page'
import { LoadingBlock } from '@/components/query-state'
import { Button } from '@/components/ui/button'
import { InvoiceDialog } from '@/features/cards/InvoiceDialog'
import { ConfirmFixa } from '@/features/recurring/ConfirmFixa'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { formatDayMonth, monthOf } from '@/lib/dates'
import { directionOf } from '@/lib/money'
import { useCards, useLeftover, useRefreshData } from '@/lib/queries'
import type { Card, LeftoverItem } from '@/lib/types'
import { cn } from '@/lib/utils'

import { BalanceDialog } from './BalanceDialog'
import {
  VISIBLE_ROWS,
  cycleTitle,
  footerText,
  isLateFixa,
  isOverdueInvoice,
  itemDetail,
  itemName,
  negativeText,
  nothingText,
  outflowText,
  staleText,
} from './leftover-labels'

const DAILY_SPENDING_NOTE = 'Não conta o gasto do dia a dia que ainda vai acontecer (mercado, transporte, comida).'

/**
 * A chave de cada linha diz que item ela é, não a posição: duas ocorrências atrasadas da mesma fixa (outubro e
 * novembro) entram no mesmo dia, e confirmar a primeira não pode deixar o formulário dela na segunda.
 */
function itemKey(item: LeftoverItem, index: number): string {
  if (item.rule_id != null && item.scheduled_date) return `fixa-${item.rule_id}-${item.scheduled_date}`
  if (item.card_id != null && item.invoice_month) return `fatura-${item.card_id}-${item.invoice_month}`
  return `${item.date}-${item.kind}-${item.name}-${index}`
}

/** Quanto vai sobrar até a véspera do próximo salário: o saldo de hoje e o que ainda sai e entra até lá. */
export function LeftoverCard() {
  const leftover = useLeftover()
  const cards = useCards()
  const [editing, setEditing] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [paying, setPaying] = useState<{ card: Card; month: string } | null>(null)
  const confirming = useSingleFlight()
  const refresh = useRefreshData()

  if (leftover.isError) {
    return (
      <SectionCard title="Até o próximo salário">
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => void leftover.refetch()}>
          Não deu para calcular. Tentar de novo
        </Button>
      </SectionCard>
    )
  }
  if (leftover.isPending) {
    return (
      <SectionCard title="Até o próximo salário">
        <LoadingBlock rows={3} />
      </SectionCard>
    )
  }

  const data = leftover.data
  const items = expanded ? data.items : data.items.slice(0, VISIBLE_ROWS)
  const hidden = data.items.length - items.length
  const stale = staleText(data)
  const negative = negativeText(data)

  function confirmButton(item: LeftoverItem) {
    const ruleId = item.rule_id
    const scheduled = item.scheduled_date
    if (!isLateFixa(item) || ruleId == null || !scheduled) return null
    return (
      <span className="self-start">
        <ConfirmFixa
          name={item.name}
          scheduled={scheduled}
          kind={item.amount_cents > 0 ? 'income' : 'expense'}
          disabled={confirming.pending}
          onConfirm={(date) =>
            void confirming.run(async () => {
              try {
                const month = monthOf(scheduled)
                await api.recurring.confirm(ruleId, date ? { month, date } : { month })
                toast.success(`“${item.name}” confirmada.`)
                void refresh()
              } catch (failure) {
                toast.error(failure instanceof Error ? failure.message : 'Não foi possível confirmar.')
              }
            })
          }
        />
      </span>
    )
  }

  function payButton(item: LeftoverItem) {
    const card = cards.data?.find((candidate) => candidate.id === item.card_id)
    if (!isOverdueInvoice(item) || !card || !item.invoice_month) return null
    const month = item.invoice_month
    return (
      <Button size="sm" variant="outline" className="self-start" onClick={() => setPaying({ card, month })}>
        Marcar como paga
      </Button>
    )
  }

  return (
    <SectionCard
      title={cycleTitle(data)}
      action={
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          {data.balance ? 'Atualizar saldo' : 'Informar saldo'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {data.balance && data.today_cents !== null ? (
          <p>
            Saldo de hoje:{' '}
            <Amount
              cents={data.today_cents}
              tone={data.today_cents < 0 ? 'negative' : undefined}
              className="font-medium"
            />{' '}
            · a partir do saldo de {formatDayMonth(data.balance.as_of)}
          </p>
        ) : (
          <p className="text-muted-foreground">Informe quanto tem na conta para ver quanto sobra.</p>
        )}
        {stale && <p className="rounded-md bg-warning-fill/15 p-2 text-xs">{stale}</p>}
        {data.items.length === 0 ? (
          <p className="text-muted-foreground">{nothingText(data)}</p>
        ) : (
          <>
            {!data.balance && (
              <p>
                <MaskedText text={outflowText(data)} />
              </p>
            )}
            <ul className="flex flex-col gap-2">
              {items.map((item, index) => {
                const detail = itemDetail(item)
                const after = item.balance_after_cents
                return (
                  <li key={itemKey(item, index)} className="flex flex-col gap-1">
                    <span className="tabular-nums">
                      {formatDayMonth(item.date)} · {itemName(item)} ·{' '}
                      <Amount cents={item.amount_cents} tone={directionOf(item.amount_cents)} />
                      {after !== null && (
                        <>
                          {' · '}
                          <span>
                            fica <Amount cents={after} tone={after < 0 ? 'negative' : undefined} />
                          </span>
                        </>
                      )}
                    </span>
                    {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
                    {payButton(item)}
                    {confirmButton(item)}
                  </li>
                )
              })}
            </ul>
            {hidden > 0 && (
              <Button variant="link" size="sm" className="h-auto self-start p-0" onClick={() => setExpanded(true)}>
                Ver mais {hidden}
              </Button>
            )}
          </>
        )}
        {data.balance && (
          <div className="flex flex-col gap-0.5 border-t pt-3">
            <p
              className={cn(
                'font-medium',
                (data.end_cents ?? 0) > 0 && 'text-income',
                (data.end_cents ?? 0) < 0 && 'text-expense',
              )}
            >
              <MaskedText text={footerText(data)} />
            </p>
            {negative && <p className="text-expense">{negative}</p>}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{DAILY_SPENDING_NOTE}</p>
      </div>
      {editing && <BalanceDialog leftover={data} onClose={() => setEditing(false)} />}
      {paying && <InvoiceDialog card={paying.card} month={paying.month} onClose={() => setPaying(null)} />}
    </SectionCard>
  )
}
