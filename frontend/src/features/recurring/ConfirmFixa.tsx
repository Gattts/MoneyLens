import { type ReactNode, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { todayIso } from '@/lib/dates'

/**
 * Confirmar uma fixa. A de hoje ou de depois confirma direto. A vencida pede o dia em que o dinheiro entrou ou
 * saiu (vem hoje): com a data da agenda, um salário atrasado ficaria antes do saldo informado e não entraria na
 * conta do que vai sobrar.
 */
export function ConfirmFixa({
  name,
  scheduled,
  kind,
  icon = null,
  disabled = false,
  onConfirm,
}: {
  name: string
  scheduled: string
  kind: 'income' | 'expense'
  icon?: ReactNode
  disabled?: boolean
  onConfirm: (date?: string) => void
}) {
  const today = todayIso()
  const [asking, setAsking] = useState(false)
  const [date, setDate] = useState(today)
  const inputId = useId()
  const label = `Confirmar ${name}`

  if (scheduled >= today || !asking) {
    const overdue = scheduled < today
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        aria-label={label}
        onClick={() => (overdue ? setAsking(true) : onConfirm(undefined))}
      >
        {icon} Confirmar
      </Button>
    )
  }

  const valid = date !== '' && date <= today
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) onConfirm(date)
      }}
    >
      <span className="flex flex-col gap-1">
        <label htmlFor={inputId} className="text-xs text-muted-foreground">
          {kind === 'income' ? 'Dia em que o dinheiro entrou' : 'Dia em que o dinheiro saiu'}
        </label>
        <Input
          id={inputId}
          type="date"
          className="h-8 w-auto"
          max={today}
          required
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </span>
      <Button size="sm" type="submit" disabled={disabled || !valid} aria-label={label}>
        Confirmar
      </Button>
      <Button size="sm" type="button" variant="ghost" onClick={() => setAsking(false)}>
        Cancelar
      </Button>
    </form>
  )
}
