import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'

import { FieldRow, FormError, SubmitButton } from '@/components/form'
import { FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { ApiError, api } from '@/lib/api'
import { addDays, daysUntil, formatDayMonth, formatMonthLabel } from '@/lib/dates'
import { fieldA11y } from '@/lib/forms'
import { formatCents } from '@/lib/money'
import { useRefreshData } from '@/lib/queries'
import type { Card, InvoiceDatesInput, InvoiceDatesPreview, InvoiceSummary } from '@/lib/types'

const HINT = 'Num fim de semana ou feriado, o app conta o dia útil seguinte.'

type Dates = Pick<InvoiceSummary, 'month' | 'closing_date' | 'due_date' | 'can_edit_closing' | 'can_edit_due'>
type Moved = InvoiceDatesPreview['moved']

interface Errors {
  closing_date?: string
  due_date?: string
  form?: string
}

/** "1 compra muda de fatura:" ou "2 compras mudam de fatura:". */
function movedTitle(count: number): string {
  return `${count} compra${count > 1 ? 's mudam' : ' muda'} de fatura:`
}

/**
 * Conferir as datas de uma fatura com o app do banco. "Está certo" confirma as mostradas; "Salvar" grava as
 * digitadas, mas antes mostra as compras que trocariam de fatura com o fechamento novo.
 */
export function InvoiceDatesForm({ card, invoice, onDone }: { card: Card; invoice: Dates; onDone: () => void }) {
  const refresh = useRefreshData()
  const saving = useSingleFlight()
  const [closing, setClosing] = useState(invoice.closing_date)
  const [due, setDue] = useState(invoice.due_date)
  const [closingTouched, setClosingTouched] = useState(false)
  const [moved, setMoved] = useState<Moved | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const edited = closing !== invoice.closing_date || due !== invoice.due_date

  function body(dates: { closing: string; due: string }): InvoiceDatesInput {
    return {
      invoice_month: invoice.month,
      ...(invoice.can_edit_closing && { closing_date: dates.closing }),
      ...(invoice.can_edit_due && { due_date: dates.due }),
    }
  }

  function changeDue(next: string) {
    setDue(next)
    setMoved(null)
    // O fechamento acompanha o vencimento (mesma distância em dias) até o usuário mexer nele.
    if (next && invoice.can_edit_closing && !closingTouched) {
      setClosing(addDays(invoice.closing_date, daysUntil(next, invoice.due_date)))
    }
  }

  function changeClosing(next: string) {
    setClosing(next)
    setClosingTouched(true)
    setMoved(null)
  }

  function showErrors(error: unknown) {
    const fields = error instanceof ApiError ? error.fieldErrors : {}
    const onField = fields.closing_date || fields.due_date
    setErrors({
      closing_date: fields.closing_date,
      due_date: fields.due_date,
      form: onField ? undefined : (error as Error).message,
    })
  }

  function save(dates: { closing: string; due: string }, { preview }: { preview: boolean }) {
    setErrors({})
    void saving.run(async () => {
      try {
        if (preview) {
          const result = await api.cards.previewDates(card.id, body(dates))
          if (result.moved.length > 0) {
            setMoved(result.moved)
            return
          }
        }
        await api.cards.saveDates(card.id, body(dates))
        void refresh()
        toast.success('Datas salvas.')
        onDone()
      } catch (error) {
        setMoved(null)
        showErrors(error)
      }
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    save({ closing, due }, { preview: true })
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onDone()}
      title="Conferir datas"
      description={`Fatura de ${formatMonthLabel(invoice.month)} do ${card.name}, como o app do banco mostra.`}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <FormError message={errors.form} />
        <div className="grid gap-3 sm:grid-cols-2">
          {invoice.can_edit_closing && (
            <FieldRow id="invoice-closing" label="Melhor dia de compra (fechamento)" error={errors.closing_date}>
              <Input
                {...fieldA11y('invoice-closing', errors.closing_date)}
                type="date"
                required
                value={closing}
                onChange={(event) => changeClosing(event.target.value)}
              />
            </FieldRow>
          )}
          {invoice.can_edit_due && (
            <FieldRow id="invoice-due" label="Vencimento" error={errors.due_date}>
              <Input
                {...fieldA11y('invoice-due', errors.due_date)}
                type="date"
                required
                value={due}
                onChange={(event) => changeDue(event.target.value)}
              />
            </FieldRow>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{HINT}</p>
        {moved && (
          <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3 text-sm" role="status">
            <p className="font-medium">{movedTitle(moved.length)}</p>
            <ul className="flex flex-col gap-0.5">
              {moved.map((item) => (
                <li key={item.id}>
                  {item.description} {formatDayMonth(item.date)} ({formatCents(item.amount_cents)}) vai para a fatura de{' '}
                  {formatMonthLabel(item.to_month)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={edited || saving.pending}
            onClick={() => save({ closing: invoice.closing_date, due: invoice.due_date }, { preview: false })}
          >
            Está certo
          </Button>
          {moved ? (
            <Button type="button" disabled={saving.pending} onClick={() => save({ closing, due }, { preview: false })}>
              Salvar mesmo assim
            </Button>
          ) : (
            <SubmitButton submitting={saving.pending} pendingText="Salvando…">
              Salvar
            </SubmitButton>
          )}
        </div>
      </form>
    </FormDialog>
  )
}
