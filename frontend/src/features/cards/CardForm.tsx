import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { FieldRow, FormActions, FormError } from '@/components/form'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { fieldA11y, showServerErrors } from '@/lib/forms'
import { centsToInput, parseMoneyToCents } from '@/lib/money'
import type { Card, CardInput } from '@/lib/types'
import { integerText, moneyField } from '@/lib/validation'

import { ruleText } from './rule-text'

const day = integerText(1, 31, 'Use um dia de 1 a 31.')
const schema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do cartão.').max(60, 'Use no máximo 60 caracteres.'),
  limit: moneyField({ emptyMessage: 'Informe o limite (pode ser 0).', allowZero: true }),
  closing_day: day,
  due_day: day,
  paid_by_other: z.boolean(),
})
type Values = z.infer<typeof schema>

interface CardFormProps {
  initial?: Card
  onSubmit: (body: CardInput) => Promise<unknown>
  onCancel: () => void
}

export function CardForm({ initial, onSubmit, onCancel }: CardFormProps) {
  const { register, handleSubmit, setError, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial
      ? {
          name: initial.name,
          limit: centsToInput(initial.limit_cents),
          closing_day: String(initial.closing_day),
          due_day: String(initial.due_day),
          paid_by_other: initial.paid_by_other,
        }
      : { name: '', limit: '', closing_day: '', due_day: '', paid_by_other: false },
  })
  const { errors, isSubmitting } = formState

  async function submit(values: Values) {
    try {
      await onSubmit({
        name: values.name,
        limit_cents: parseMoneyToCents(values.limit) ?? 0,
        closing_day: Number(values.closing_day),
        due_day: Number(values.due_day),
        archived: initial?.archived ?? false,
        paid_by_other: values.paid_by_other,
      })
    } catch (error) {
      showServerErrors(error, setError, { limit_cents: 'limit' }, Object.keys(schema.shape))
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-5">
      <FormError message={errors.root?.server?.message} />
      <FieldGroup className="gap-4">
        <FieldRow id="name" label="Nome do cartão" error={errors.name?.message}>
          <Input
            {...fieldA11y('name', errors.name?.message)}
            {...register('name')}
            maxLength={60}
            placeholder="Ex.: Nubank"
          />
        </FieldRow>
        <FieldRow id="limit" label="Limite" error={errors.limit?.message}>
          <Input
            {...fieldA11y('limit', errors.limit?.message)}
            {...register('limit')}
            inputMode="decimal"
            placeholder="0,00"
          />
        </FieldRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow
            id="closing_day"
            label="Dia do fechamento"
            error={errors.closing_day?.message}
            description="Compras feitas a partir deste dia vão para a fatura seguinte."
          >
            <Input
              {...fieldA11y('closing_day', errors.closing_day?.message)}
              {...register('closing_day')}
              type="number"
              inputMode="numeric"
              min={1}
              max={31}
            />
          </FieldRow>
          <FieldRow
            id="due_day"
            label="Dia do vencimento"
            error={errors.due_day?.message}
            description="Dia em que a fatura vence."
          >
            <Input
              {...fieldA11y('due_day', errors.due_day?.message)}
              {...register('due_day')}
              type="number"
              inputMode="numeric"
              min={1}
              max={31}
            />
          </FieldRow>
        </div>
        {initial?.rule_learned && (
          <p className="text-xs text-muted-foreground">
            O app aprendeu: {ruleText(initial.rule)}. Não precisa mudar os dias aqui; mude só se o banco mudou o cartão
            (aí o app recomeça a aprender).
          </p>
        )}
        <div className="flex flex-col gap-1">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4"
              aria-describedby="paid_by_other-help"
              {...register('paid_by_other')}
            />
            A fatura é de outra pessoa; eu mando a minha parte
          </label>
          <p id="paid_by_other-help" className="pl-6 text-xs text-muted-foreground">
            Lance só as suas compras. Quando mandar a sua parte, registre em Cartões → Ver faturas → Antecipar pagamento
            (ou Marcar como paga), e não como despesa. O pagamento que quem é dono do cartão faz ao banco não conta como
            seu.
          </p>
        </div>
      </FieldGroup>
      <FormActions submitting={isSubmitting} onCancel={onCancel} />
    </form>
  )
}
