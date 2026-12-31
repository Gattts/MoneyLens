import { useCallback } from 'react'
import { toast } from 'sonner'

import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { monthOf } from '@/lib/dates'
import { useRefreshData } from '@/lib/queries'

/**
 * Confirmar uma fixa pela data da agenda (`scheduled`), uma por vez: o mês vem da agenda, e o dia, quando a pessoa
 * escolhe, é o dia em que o dinheiro entrou ou saiu. Depois, recarrega tudo que é calculado.
 */
export function useConfirmFixa(): {
  pending: boolean
  confirm: (fixa: { ruleId: number; name: string; scheduled: string }, date?: string) => Promise<void>
} {
  const { run, pending } = useSingleFlight()
  const refresh = useRefreshData()
  const confirm = useCallback(
    async (fixa: { ruleId: number; name: string; scheduled: string }, date?: string) => {
      await run(async () => {
        try {
          const month = monthOf(fixa.scheduled)
          await api.recurring.confirm(fixa.ruleId, date ? { month, date } : { month })
          toast.success(`“${fixa.name}” confirmada.`)
        } catch (failure) {
          toast.error(failure instanceof Error ? failure.message : 'Não foi possível confirmar.')
          return
        }
        // A vez só solta quando a lista nova chega. Até lá, os Confirmar seguem desligados, e o clique seguinte não cai
        // na fixa que sobe para o lugar da confirmada. Fora do try: o invalidate não rejeita, e uma confirmação que deu
        // certo nunca vira "Não foi possível confirmar."
        await refresh()
      })
    },
    [run, refresh],
  )
  return { pending, confirm }
}

/** O que `useConfirmFixa` devolve: o Resumo passa UMA instância às Pendências e ao calendário. */
export type ConfirmFixaState = ReturnType<typeof useConfirmFixa>
