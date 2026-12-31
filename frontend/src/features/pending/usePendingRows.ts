import { addMonths, monthOf } from '@/lib/dates'
import { useLeftover, useMonthSummary } from '@/lib/queries'

import { bucketsOf, cardFixasUntil, pendingRows, type PendingRow } from './pending-rows'

/**
 * As Pendências de hoje: as linhas do "Vai sobrar" (as fixas fora do cartão e as faturas) e as fixas no cartão a
 * confirmar dos resumos do mês atual e do anterior. O resumo que falha, ou que ainda é o de outro mês
 * (`isPlaceholderData`), conta como lista vazia: as linhas do "Vai sobrar" aparecem mesmo assim. `isError` e `retry`
 * falam só do "Vai sobrar"; `isPending` espera também os resumos, para o número não mudar logo depois de aparecer.
 */
export function usePendingRows(today: string): {
  rows: PendingRow[] | undefined
  isPending: boolean
  isError: boolean
  retry: () => void
} {
  const leftover = useLeftover()
  const month = monthOf(today)
  const current = useMonthSummary(month)
  const previous = useMonthSummary(addMonths(month, -1))
  const pendingOf = (query: typeof current) => (query.data && !query.isPlaceholderData ? query.data.pending : [])
  const lists = [pendingOf(current), pendingOf(previous)]
  const rows = leftover.data
    ? pendingRows(leftover.data, cardFixasUntil(today, lists), today, bucketsOf(lists))
    : undefined
  return {
    rows,
    isPending: leftover.isPending || current.isPending || previous.isPending,
    isError: leftover.isError,
    retry: () => void leftover.refetch(),
  }
}
