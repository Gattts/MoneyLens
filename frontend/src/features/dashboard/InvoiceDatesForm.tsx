import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'

import { Amount } from '@/components/money-display'
import { FieldRow, FormError, SubmitButton } from '@/components/form'
import { FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { ApiError, api } from '@/lib/api'
import { addDays, daysUntil, formatDate, formatDayMonth, formatMonthLabel } from '@/lib/dates'
import { fieldA11y } from '@/lib/forms'
import { useRefreshData } from '@/lib/queries'
import type { Card, InvoiceDatesInput, InvoiceDatesPreview, InvoiceSummary } from '@/lib/types'

/** A dica do vencimento que não é dia útil: serve para o banco que mostra o contrato e para o que mostra a cobrança. */
function dueHint(invoice: Dates): string | undefined {
  if (invoice.shown_due_date === invoice.due_date) return undefined
  const [shown, charge] = [formatDayMonth(invoice.shown_due_date), formatDayMonth(invoice.due_date)]
  return (
    `${shown} não é dia útil; o banco cobra em ${charge}. ` +
    `Pode digitar ${shown} ou ${charge}, como o app do banco mostrar.`
  )
}

type Dates = Pick<
  InvoiceSummary,
  'month' | 'closing_date' | 'due_date' | 'shown_due_date' | 'can_edit_closing' | 'can_edit_due' | 'status'
>

interface Errors {
  closing_date?: string
  due_date?: string
  form?: string
}

/** "1 compra muda de fatura:" ou "2 compras mudam de fatura:". */
function movedTitle(count: number): string {
  return `${count} compra${count > 1 ? 's mudam' : ' muda'} de fatura:`
}

/** O que muda com o fechamento novo: a fatura que fecha agora ou volta a ficar aberta. */
function openChange(invoice: Dates, preview: InvoiceDatesPreview, closing: string): string | null {
  if (preview.open_before === preview.open_after) return null
  const name = formatMonthLabel(invoice.month)
  if (preview.open_after === invoice.month) {
    return `A fatura de ${name} volta a ficar aberta e fecha em ${formatDayMonth(closing)}.`
  }
  return (
    `A fatura de ${name} fecha agora (${formatDayMonth(closing)}). As compras de ${formatDayMonth(closing)} em ` +
    `diante vão para a de ${formatMonthLabel(preview.open_after)}. Se o dia estiver errado, dá para corrigir até o ` +
    'vencimento, em Conferir datas, no Início do mês em que ela vence.'
  )
}

/** O dia útil seguinte a um sábado ou domingo (os feriados, a tela não conhece). */
function weekday(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay()
  return day === 6 ? addDays(iso, 2) : day === 0 ? addDays(iso, 1) : iso
}

/**
 * Para onde vai o fechamento quando o vencimento muda. Entre o vencimento mostrado e o dia da cobrança, todos
 * sem expediente, ele não se mexe: é a mesma cobrança. Fora disso, só no cartão que fecha N dias antes do
 * vencimento ele anda o mesmo que a cobrança; no de dia fixo, o fechamento só muda se a pessoa mudar.
 */
function closingFor(card: Card, invoice: Dates, due: string): string {
  const [first, last] = [invoice.shown_due_date, invoice.due_date].sort()
  if ((due >= first && due <= last) || card.rule.closing_gap === null) return invoice.closing_date
  return addDays(invoice.closing_date, daysUntil(weekday(due), invoice.due_date))
}

/**
 * Conferir as datas de uma fatura com o app do banco. "Está certo" confirma as mostradas; "Salvar" grava as
 * digitadas, mas antes mostra as compras que trocariam de fatura com o fechamento novo.
 */
export function InvoiceDatesForm({ card, invoice, onDone }: { card: Card; invoice: Dates; onDone: () => void }) {
  const refresh = useRefreshData()
  const saving = useSingleFlight()
  const [closing, setClosing] = useState(invoice.closing_date)
  const [due, setDue] = useState(invoice.shown_due_date)
  const [closingTouched, setClosingTouched] = useState(false)
  const [preview, setPreview] = useState<InvoiceDatesPreview | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const edited = closing !== invoice.closing_date || due !== invoice.shown_due_date
  const open = invoice.status === 'open'
  const change = preview && openChange(invoice, preview, closing)

  function body(dates: { closing: string; due: string }): InvoiceDatesInput {
    return {
      invoice_month: invoice.month,
      ...(invoice.can_edit_closing && { closing_date: dates.closing }),
      ...(invoice.can_edit_due && { due_date: dates.due }),
    }
  }

  function changeDue(next: string) {
    setDue(next)
    setPreview(null)
    // Só na aberta: o fechamento da fechada já aconteceu e só muda se a pessoa mexer nele.
    if (next && open && invoice.can_edit_closing && !closingTouched) setClosing(closingFor(card, invoice, next))
  }

  function changeClosing(next: string) {
    setClosing(next)
    setClosingTouched(true)
    setPreview(null)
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
          if (result.moved.length > 0 || result.open_before !== result.open_after) {
            setPreview(result)
            return
          }
        }
        await api.cards.saveDates(card.id, body(dates))
        void refresh()
        toast.success('Datas salvas.')
        onDone()
      } catch (error) {
        setPreview(null)
        showErrors(error)
      }
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const missing: Errors = {
      ...(invoice.can_edit_closing && !closing && { closing_date: 'Informe o fechamento.' }),
      ...(invoice.can_edit_due && !due && { due_date: 'Informe o vencimento.' }),
    }
    if (missing.closing_date || missing.due_date) {
      setErrors(missing)
      return
    }
    save({ closing, due }, { preview: true })
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onDone()}
      title="Conferir datas"
      description={
        `Fatura que ${open ? 'fecha' : 'fechou'} em ${formatDayMonth(invoice.closing_date)} e vence em ` +
        `${formatDate(invoice.shown_due_date)} do ${card.name}. Confira no app do banco.`
      }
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
            <FieldRow id="invoice-due" label="Vencimento" error={errors.due_date} description={dueHint(invoice)}>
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
        {preview && (
          <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3 text-sm" role="status">
            {change && <p className="font-medium">{change}</p>}
            {preview.moved.length > 0 && (
              <>
                <p className="font-medium">{movedTitle(preview.moved.length)}</p>
                <ul className="flex flex-col gap-0.5">
                  {preview.moved.map((item) => (
                    // Aqui a pessoa edita datas, não valores: com o olho fechado, o valor da compra fica escondido.
                    <li key={item.id}>
                      {item.description} {formatDayMonth(item.date)} (<Amount cents={item.amount_cents} />) vai para a
                      fatura de {formatMonthLabel(item.to_month)}
                    </li>
                  ))}
                </ul>
              </>
            )}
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
            onClick={() => save({ closing: invoice.closing_date, due: invoice.shown_due_date }, { preview: false })}
          >
            Está certo
          </Button>
          {preview ? (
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
