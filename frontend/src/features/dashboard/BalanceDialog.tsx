import { useQueryClient } from '@tanstack/react-query'
import { type FormEvent, Fragment, useState } from 'react'
import { toast } from 'sonner'

import { FieldRow, FormError, SubmitButton } from '@/components/form'
import { FormDialog } from '@/components/FormDialog'
import { Amount } from '@/components/money-display'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { ApiError, api } from '@/lib/api'
import { addDays, formatDayMonth, todayIso } from '@/lib/dates'
import { directionOf, parseMoneyToCents } from '@/lib/money'
import { keys, useRefreshData } from '@/lib/queries'
import type { Leftover } from '@/lib/types'
import { moneyField } from '@/lib/validation'

import { fixasInside } from './leftover-labels'

const MAX_AGE_DAYS = 60 // a API recusa saldo de mais de 60 dias atrás
const HELP =
  'Some o saldo das contas de onde saem seus pagamentos, sem caixinhas e aplicações. Conta como dentro dele o que ' +
  'já estiver registrado com data até esse dia, e as fixas da lista abaixo. Se uma fatura desse dia já saiu da ' +
  'conta, marque como paga antes de salvar: o pagamento ou a despesa com a data do saldo que você lançar depois ' +
  'conta como saída.'
const SIGNS = [
  { value: 'positive', label: 'Tenho na conta' },
  { value: 'negative', label: 'Estou no negativo (cheque especial)' },
] as const
const MINUS = /^\s*[-−]/ // o teclado do celular nem sempre tem o "-"; o "−" vem de colar um valor

type Sign = (typeof SIGNS)[number]['value']

interface Errors {
  amount_cents?: string
  as_of?: string
  form?: string
}

/** Informar o saldo em conta de um dia; o valor vai sem sinal, e a escolha diz se é negativo. */
export function BalanceDialog({ leftover, onClose }: { leftover: Leftover; onClose: () => void }) {
  const queryClient = useQueryClient()
  const refresh = useRefreshData()
  const saving = useSingleFlight()
  const today = todayIso()
  const [sign, setSign] = useState<Sign>('positive')
  const [amount, setAmount] = useState('')
  const [asOf, setAsOf] = useState(today)
  const [errors, setErrors] = useState<Errors>({})
  const fixas = fixasInside(leftover, asOf)

  function changeAmount(text: string) {
    if (MINUS.test(text)) {
      setSign('negative')
      setAmount(text.replace(MINUS, ''))
      return
    }
    setAmount(text)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const checked = moneyField({ allowZero: true }).safeParse(amount)
    if (!checked.success) {
      setErrors({ amount_cents: checked.error.issues[0]?.message })
      return
    }
    const cents = parseMoneyToCents(amount) ?? 0
    const body = { amount_cents: sign === 'negative' ? -cents : cents, as_of: asOf }
    void saving.run(async () => {
      try {
        queryClient.setQueryData(keys.leftover, await api.accountBalance.save(body))
        void refresh()
        toast.success('Saldo salvo.')
        onClose()
      } catch (error) {
        const fields = error instanceof ApiError ? error.fieldErrors : {}
        const onField = fields.amount_cents || fields.as_of
        setErrors({
          amount_cents: fields.amount_cents,
          as_of: fields.as_of,
          form: onField ? undefined : (error as Error).message,
        })
      }
    })
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={leftover.balance ? 'Atualizar saldo' : 'Informar saldo'}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <FormError message={errors.form} />
        <SegmentedControl
          label="Situação da conta"
          name="balance-sign"
          value={sign}
          options={SIGNS}
          onChange={setSign}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldRow id="balance-amount" label="Valor" error={errors.amount_cents}>
            <Input
              id="balance-amount"
              inputMode="decimal"
              placeholder="0,00"
              value={amount}
              onChange={(event) => changeAmount(event.target.value)}
            />
          </FieldRow>
          <FieldRow id="balance-date" label="Data do saldo" error={errors.as_of}>
            <Input
              id="balance-date"
              type="date"
              min={addDays(today, -MAX_AGE_DAYS)}
              max={today}
              value={asOf}
              onChange={(event) => setAsOf(event.target.value)}
            />
          </FieldRow>
        </div>
        <p className="text-xs text-muted-foreground">{HELP}</p>
        {fixas.length > 0 && (
          <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3 text-xs">
            <p>
              Contam como já dentro deste saldo:{' '}
              {fixas.map((fixa, index) => (
                <Fragment key={`${fixa.rule_id}-${fixa.date}`}>
                  {index > 0 && ' · '}
                  {fixa.description} {formatDayMonth(fixa.date)}{' '}
                  <Amount cents={fixa.amount_cents} tone={directionOf(fixa.amount_cents)} visible />
                </Fragment>
              ))}
              .
            </p>
            <p className="text-muted-foreground">
              Se alguma ainda não aconteceu, informe o saldo de novo depois que ela acontecer.
            </p>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <SubmitButton submitting={saving.pending} pendingText="Salvando…">
            Salvar
          </SubmitButton>
        </div>
      </form>
    </FormDialog>
  )
}
