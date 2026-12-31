import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { type RefObject, useState } from 'react'

import { Amount, MaskedText } from '@/components/money-display'
import { LoadingBlock, QueryError } from '@/components/query-state'
import { FormDialog } from '@/components/FormDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { addMonths, formatDate, formatDayMonth, formatMonthLabel } from '@/lib/dates'
import { toast } from 'sonner'

import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { PAYMENT_SOURCE_LABELS } from '@/lib/labels'
import { useInvoice, useRefreshData } from '@/lib/queries'
import type { Card, CardPayment, Invoice, InvoiceStatus, Transaction } from '@/lib/types'

import { invoiceStatusText, invoiceTotalText } from './invoice-status'
import { PaymentForm } from './PaymentForm'

// A fatura aberta também recebe pagamento: é a antecipação (a parte mandada à dona do cartão, por exemplo).
const PAYABLE: InvoiceStatus[] = ['open', 'closed', 'overdue', 'partially_paid']

function PaymentsSection({ cardId, invoice }: { cardId: number; invoice: Invoice }) {
  const refresh = useRefreshData()
  const removing = useSingleFlight()
  const [paying, setPaying] = useState(false)

  function remove(payment: CardPayment) {
    void removing.run(async () => {
      try {
        await api.cardPayments.remove(payment.id)
        toast.success('Pagamento excluído.')
        void refresh()
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : 'Não foi possível excluir.')
      }
    })
  }

  return (
    <div className="flex flex-col gap-2">
      {invoice.payments.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {invoice.payments.map((payment) => (
            <li key={payment.id} className="flex items-center justify-between gap-2">
              <span>
                Pago em {formatDate(payment.paid_on)} · <Amount cents={payment.amount_cents} /> ·{' '}
                {PAYMENT_SOURCE_LABELS[payment.source]}
              </span>
              {payment.source !== 'card_invoice' && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={removing.pending}
                  aria-label={`Excluir pagamento de ${formatDate(payment.paid_on)}`}
                  onClick={() => remove(payment)}
                >
                  Excluir
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {PAYABLE.includes(invoice.status) &&
        (paying ? (
          <PaymentForm
            cardId={cardId}
            month={invoice.month}
            remainingCents={invoice.remaining_cents}
            onDone={() => setPaying(false)}
          />
        ) : (
          <Button variant="outline" size="sm" className="self-start" onClick={() => setPaying(true)}>
            {invoice.status === 'open' ? 'Antecipar pagamento' : 'Marcar como paga'}
          </Button>
        ))}
    </div>
  )
}

/** "outubro de 2026 (vence em 17/10)": o mês da fatura e o dia em que ela vence. */
function invoiceName(invoice: Invoice['neighbors'][number]): string {
  return `${formatMonthLabel(invoice.month)} (vence em ${formatDayMonth(invoice.shown_due_date)})`
}

/**
 * Uma compra da fatura. A que está aqui pela data pode ir para a fatura anterior ou para a seguinte (onde o banco
 * cobrou); a que veio de outra fatura pode voltar para a da data.
 */
function PurchaseRow({ purchase, neighbors }: { purchase: Transaction; neighbors: Invoice['neighbors'] }) {
  const refresh = useRefreshData()
  const choosing = useSingleFlight()
  const [moving, setMoving] = useState(false)

  function choose(target: Invoice['neighbors'][number] | null) {
    void choosing.run(async () => {
      try {
        const changed = await api.transactions.chooseInvoice(purchase.id, target?.month ?? null)
        const followers = changed.length > 1 ? ' As parcelas seguintes foram junto.' : ''
        toast.success(
          target === null
            ? 'Compra de volta à fatura da data.'
            : `Compra movida para a fatura de ${invoiceName(target)}.${followers}`,
        )
        setMoving(false)
        void refresh()
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : 'Não foi possível mudar a fatura da compra.')
      }
    })
  }

  return (
    <li className="flex flex-col gap-2 py-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">
            {purchase.description}
            {purchase.installment_total && (
              <Badge variant="outline" className="ml-2">
                {purchase.installment_number}/{purchase.installment_total}
              </Badge>
            )}
          </p>
          <p className="text-xs text-muted-foreground">{formatDate(purchase.date)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {/* Compra sai com ↓ e estorno (crédito na fatura) com ↑: a regra do dinheiro. */}
          <Amount cents={purchase.amount_cents} tone={purchase.kind} />
          {!purchase.invoice_month && neighbors.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={moving}
              aria-label={`Mover ${purchase.description}`}
              onClick={() => setMoving((open) => !open)}
            >
              Mover
            </Button>
          )}
        </div>
      </div>
      {purchase.invoice_month ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">A data é de outra fatura; o banco cobrou nesta.</p>
          <Button
            size="sm"
            variant="outline"
            disabled={choosing.pending}
            aria-label={`Voltar ${purchase.description} para a fatura da data`}
            onClick={() => choose(null)}
          >
            Voltar para a fatura da data
          </Button>
        </div>
      ) : (
        moving && (
          <div className="flex flex-wrap gap-2">
            {neighbors.map((target) => (
              <Button
                key={target.month}
                size="sm"
                variant="outline"
                // o nome com o vencimento é longo: no celular estreito, o botão quebra a linha em vez de sair da tela
                className="h-auto max-w-full py-1 text-left whitespace-normal"
                disabled={choosing.pending}
                onClick={() => choose(target)}
              >
                Para a fatura de {invoiceName(target)}
              </Button>
            ))}
          </div>
        )
      )}
    </li>
  )
}

/** Faturas do cartão, uma por vez; começa em `month` (o aviso de uma fatura vencida) ou na fatura atual. */
export function InvoiceDialog({
  card,
  month: initialMonth,
  onClose,
  returnFocusTo,
}: {
  card: Card
  month?: string
  onClose: () => void
  /** Ao fechar, o foco volta a este botão, o que abriu a janela, se ele ainda estiver na tela (ver `FormDialog`). */
  returnFocusTo?: RefObject<HTMLElement | null>
}) {
  const [month, setMonth] = useState(initialMonth ?? card.current_invoice.month)
  const invoice = useInvoice(card.id, { month })

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Fatura ${card.name}`}
      returnFocusTo={returnFocusTo}
    >
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label="Fatura anterior"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeftIcon />
        </Button>
        <span className="text-sm font-medium" aria-live="polite">
          Fatura de {formatMonthLabel(month)}
        </span>
        <Button variant="outline" size="icon" aria-label="Próxima fatura" onClick={() => setMonth(addMonths(month, 1))}>
          <ChevronRightIcon />
        </Button>
      </div>
      {invoice.isError ? (
        <QueryError error={invoice.error} onRetry={() => void invoice.refetch()} />
      ) : !invoice.data ? (
        <LoadingBlock rows={4} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 rounded-lg border p-3 text-sm">
            <div>
              <p className="text-muted-foreground">Total</p>
              <p className="text-lg font-semibold tabular-nums">
                <MaskedText text={invoiceTotalText(invoice.data.total_cents)} />
              </p>
            </div>
            <div className="text-right">
              <Badge variant="outline">
                <MaskedText text={invoiceStatusText(invoice.data)} />
              </Badge>
            </div>
            <p className="text-muted-foreground">Fecha em {formatDate(invoice.data.closing_date)}</p>
            <p className="text-right text-muted-foreground">Vence em {formatDate(invoice.data.due_date)}</p>
            <p className="col-span-2 text-xs text-muted-foreground">
              Compras de {formatDate(invoice.data.period_start)} a {formatDate(invoice.data.period_end)}.
            </p>
          </div>
          <PaymentsSection key={invoice.data.month} cardId={card.id} invoice={invoice.data} />
          {invoice.data.transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma compra nesta fatura.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {invoice.data.transactions.map((purchase) => (
                // o servidor de antes (na janela entre os deploys) não manda as vizinhas: sem elas, nada de Mover
                <PurchaseRow key={purchase.id} purchase={purchase} neighbors={invoice.data.neighbors ?? []} />
              ))}
            </ul>
          )}
        </div>
      )}
    </FormDialog>
  )
}
