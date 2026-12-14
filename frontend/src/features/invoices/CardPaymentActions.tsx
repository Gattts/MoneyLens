import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { addMonths, formatMonthLabel } from '@/lib/dates'
import { useInvoiceMonth } from '@/lib/queries'
import type { Card, InvoiceLine } from '@/lib/types'

/** A fatura aberta na data da linha (pela regra do cartão) e as duas anteriores; a última fechada vem marcada. */
function invoiceOptions(open: string | undefined): { months: string[]; lastClosed: string } {
  if (!open) return { months: [], lastClosed: '' }
  return { months: [addMonths(open, -2), addMonths(open, -1), open], lastClosed: addMonths(open, -1) }
}

/** Linha do extrato que parece pagamento de fatura: registrar (na sugerida ou na escolhida) ou devolver. */
export function CardPaymentActions({
  line,
  cards,
  onChanged,
}: {
  line: InvoiceLine
  cards: Card[]
  onChanged: () => void
}) {
  const suggestion = line.payment_suggestion
  const [another, setAnother] = useState(false)
  const [cardId, setCardId] = useState('')
  const [chosenMonth, setChosenMonth] = useState('')
  const acting = useSingleFlight()
  const card = cards.find((item) => String(item.id) === cardId)
  const openMonth = useInvoiceMonth(card?.id, line.date)
  const { months, lastClosed } = invoiceOptions(card ? openMonth.data?.month : undefined)
  const month = months.includes(chosenMonth) ? chosenMonth : lastClosed

  function act(request: () => Promise<unknown>) {
    void acting.run(async () => {
      try {
        await request()
        onChanged()
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : 'Não foi possível concluir.')
      }
    })
  }

  function register() {
    const body = suggestion
      ? { card_id: suggestion.card_id, invoice_month: suggestion.invoice_month }
      : { card_id: Number(cardId), invoice_month: month }
    act(() => api.invoiceLines.registerPayment(line.id, body))
  }

  function chooseCard(next: string) {
    setCardId(next)
    setChosenMonth('') // outro cartão, outro fechamento: volta para a última fatura fechada dele
  }

  // Já registrado (à mão ou pela fatura do cartão): "Não é pagamento" seria lido como dispensar e lançaria o mesmo
  // dinheiro como despesa. Sobra só a saída para outro pagamento do mesmo valor, que abre cartão e fatura.
  const registered = line.manual_payment || line.invoice_payment
  if (registered && !another) {
    return (
      <Button size="sm" variant="outline" onClick={() => setAnother(true)}>
        É outro pagamento
      </Button>
    )
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      {!suggestion && (
        <>
          <NativeSelect
            aria-label="Cartão do pagamento"
            value={cardId}
            onChange={(event) => chooseCard(event.target.value)}
          >
            <NativeSelectOption value="">Cartão…</NativeSelectOption>
            {cards
              .filter((item) => !item.archived)
              .map((item) => (
                <NativeSelectOption key={item.id} value={String(item.id)}>
                  {item.name}
                </NativeSelectOption>
              ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Fatura paga"
            value={month}
            disabled={!card}
            onChange={(event) => setChosenMonth(event.target.value)}
          >
            {months.length === 0 && <NativeSelectOption value="">Fatura…</NativeSelectOption>}
            {months.map((option) => (
              <NativeSelectOption key={option} value={option}>
                Fatura de {formatMonthLabel(option)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </>
      )}
      <Button size="sm" disabled={acting.pending || (!suggestion && !cardId)} onClick={register}>
        Registrar pagamento
      </Button>
      {!registered && (
        <Button
          size="sm"
          variant="outline"
          disabled={acting.pending}
          onClick={() => act(() => api.invoiceLines.include(line.id))}
        >
          Não é pagamento
        </Button>
      )}
    </span>
  )
}
