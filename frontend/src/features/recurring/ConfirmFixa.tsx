import { type ReactNode, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { todayIso } from '@/lib/dates'
import { cn } from '@/lib/utils'

/**
 * Confirmar uma fixa. A de hoje ou de depois confirma direto. A vencida pergunta o dia em que o dinheiro entrou ou
 * saiu, com o dia da agenda marcado: no caso comum ela foi paga em dia e só confirmada depois. Quem recebeu com
 * atraso troca o dia, e o lançamento fica no mês e do lado do saldo certos.
 *
 * Com `askDate` falso (fixa no cartão), confirma direto: a data da agenda escolhe a fatura, e o dinheiro sai pelo
 * pagamento dela.
 */
export function ConfirmFixa({
  name,
  scheduled,
  kind,
  askDate = true,
  icon = null,
  disabled = false,
  controlClassName,
  onConfirm,
}: {
  name: string
  scheduled: string
  kind: 'income' | 'expense'
  askDate?: boolean
  icon?: ReactNode
  disabled?: boolean
  /** Classe a mais em cada botão e no campo do dia: o card Dinheiro da Hoje passa a altura de toque do celular. */
  controlClassName?: string
  onConfirm: (date?: string) => void
}) {
  const today = todayIso()
  const [asking, setAsking] = useState(false)
  const [date, setDate] = useState(scheduled < today ? scheduled : today)
  const inputId = useId()
  const label = `Confirmar ${name}`

  if (scheduled >= today || !askDate || !asking) {
    const overdue = askDate && scheduled < today
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        aria-label={label}
        className={controlClassName}
        onClick={(event) => {
          // O 2º clique de um clique (ou toque) duplo chega com detail 2, às vezes já no Confirmar da fixa que subiu
          // para o lugar desta. O teclado manda 0, então Enter e Espaço continuam valendo.
          if (event.detail > 1) return
          if (overdue) setAsking(true)
          else onConfirm(undefined)
        }}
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
          className={cn('h-8 w-auto', controlClassName)}
          max={today}
          required
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </span>
      <Button size="sm" type="submit" disabled={disabled || !valid} aria-label={label} className={controlClassName}>
        Confirmar
      </Button>
      <Button size="sm" type="button" variant="ghost" className={controlClassName} onClick={() => setAsking(false)}>
        Cancelar
      </Button>
    </form>
  )
}
