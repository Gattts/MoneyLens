import { useQueryClient } from '@tanstack/react-query'
import { XIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { ConfirmFixa } from '@/features/recurring/ConfirmFixa'
import type { RecurringDraft } from '@/features/recurring/RecurringForm'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { keys, useCards, useRefreshData } from '@/lib/queries'
import type { Card, Notice } from '@/lib/types'

/** O que uma ação do aviso pede ao painel: abrir a fatura, o formulário de fixa ou a confirmação, ou sair dele. */
export type NoticeAction =
  | { type: 'pay'; card: Card; month: string }
  | { type: 'fixa'; draft: RecurringDraft }
  | { type: 'duplicate'; notice: Notice }
  | { type: 'leave' }

const errorText = (failure: unknown) => (failure instanceof Error ? failure.message : 'Não foi possível concluir.')

/** A fixa sugerida por um aviso "Virar fixa"; null se faltar algo (o aviso veio incompleto). */
function fixaDraft(notice: Notice): RecurringDraft | null {
  const data = notice.data
  if (
    !data.description ||
    data.amount_cents == null ||
    data.category_id == null ||
    data.day_of_month == null ||
    !data.payment_method ||
    !data.start_month
  )
    return null
  return {
    description: data.description,
    amount_cents: data.amount_cents,
    category_id: data.category_id,
    day_of_month: data.day_of_month,
    payment_method: data.payment_method,
    start_month: data.start_month,
    bucket: data.bucket ?? null,
    card_id: data.card_id ?? null,
  }
}

/** Os botões de um aviso aberto; o aviso fechado não tem ações. */
export function NoticeActions({ notice, onAction }: { notice: Notice; onAction: (action: NoticeAction) => void }) {
  const isInvoice = notice.kind.startsWith('invoice_')
  const cards = useCards(isInvoice)
  const refresh = useRefreshData()
  const queryClient = useQueryClient()
  const flight = useSingleFlight()
  if (notice.closed_at !== null) return null
  const data = notice.data

  const close = () =>
    void flight.run(async () => {
      try {
        queryClient.setQueryData(keys.notices, await api.notices.close(notice.id))
      } catch (failure) {
        toast.error(errorText(failure))
      }
    })

  const confirm = (date?: string) =>
    void flight.run(async () => {
      if (data.rule_id == null || !data.month) return
      try {
        await api.recurring.confirm(data.rule_id, date ? { month: data.month, date } : { month: data.month })
        toast.success(`“${data.description ?? ''}” confirmada.`)
        void refresh()
      } catch (failure) {
        toast.error(errorText(failure))
      }
    })

  if (isInvoice) {
    const card = cards.data?.find((item) => item.id === data.card_id)
    if (!card || !data.invoice_month) return null
    const month = data.invoice_month
    return (
      <Actions>
        <Button size="sm" variant="outline" onClick={() => onAction({ type: 'pay', card, month })}>
          Marcar como paga
        </Button>
      </Actions>
    )
  }
  switch (notice.kind) {
    case 'recurring_due_soon':
    case 'recurring_due_today':
    case 'recurring_overdue':
      if (!data.due_date) return null
      return (
        <Actions>
          {/* Os lembretes são só de fixas de despesa (fora do cartão). */}
          <ConfirmFixa
            name={data.description ?? ''}
            scheduled={data.due_date}
            kind="expense"
            disabled={flight.pending}
            onConfirm={confirm}
          />
        </Actions>
      )
    case 'duplicate_charge':
      return (
        <Actions>
          <Button size="sm" variant="outline" onClick={() => onAction({ type: 'duplicate', notice })}>
            É duplicada
          </Button>
          <Button size="sm" variant="ghost" disabled={flight.pending} onClick={close}>
            Não é
          </Button>
        </Actions>
      )
    case 'price_increase':
      return (
        <Actions>
          <Button size="sm" variant="link" className="px-0" asChild>
            <Link to="/lancamentos" onClick={() => onAction({ type: 'leave' })}>
              Ver lançamentos
            </Link>
          </Button>
        </Actions>
      )
    case 'new_recurring': {
      const draft = fixaDraft(notice)
      return (
        <Actions>
          {draft && (
            <Button size="sm" variant="outline" onClick={() => onAction({ type: 'fixa', draft })}>
              Virar fixa
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={flight.pending} onClick={close}>
            Agora não
          </Button>
        </Actions>
      )
    }
    case 'leftover_short':
    case 'leftover_low':
      // Fechar silencia o aviso até o próximo salário: no ciclo seguinte, ele pode voltar.
      return (
        <Actions>
          <Button size="sm" variant="outline" asChild>
            <Link to="/financas" onClick={() => onAction({ type: 'leave' })}>
              Ver no Resumo
            </Link>
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="ml-auto"
            aria-label="Fechar aviso"
            disabled={flight.pending}
            onClick={close}
          >
            <XIcon />
          </Button>
        </Actions>
      )
    default:
      return null
  }
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>
}
