import { type KeyboardEvent, type ReactNode, type RefObject, useRef, useState } from 'react'

import { SectionCard } from '@/components/page'
import { QueryError } from '@/components/query-state'
import { Skeleton } from '@/components/ui/skeleton'
import type { ConfirmFixaState } from '@/features/recurring/useConfirmFixa'
import { formatMonthLabel, monthOf } from '@/lib/dates'
import { useValuesHidden } from '@/lib/hidden-values'
import { useCards, useMonthInvoices, useTransactions } from '@/lib/queries'
import type { PendingOccurrence } from '@/lib/types'
import { cn } from '@/lib/utils'

import { DayPanel } from './DayPanel'
import {
  SPEND_MIX,
  type SpendLevel,
  dayBills,
  dayLabel,
  daySpending,
  monthGrid,
  moveWithinMonth,
  spendLevel,
} from './calendar'

const WEEKDAYS = [
  ['D', 'domingo'],
  ['S', 'segunda'],
  ['T', 'terça'],
  ['Q', 'quarta'],
  ['Q', 'quinta'],
  ['S', 'sexta'],
  ['S', 'sábado'],
] as const

/** O tom de todo dia com gasto quando o olho está fechado: o do meio, que não diz se o dia gastou muito ou pouco. */
const HIDDEN_LEVEL: SpendLevel = 2

/** O tom do dia: a cor de saída a SPEND_MIX por cima do card (a mesma conta do teste de contraste). */
function toneStyle(level: SpendLevel) {
  return level === 0
    ? undefined
    : { backgroundColor: `color-mix(in srgb, var(--expense) ${SPEND_MIX[level - 1] * 100}%, transparent)` }
}

/** O deslocamento de cada tecla, a partir do dia com o foco; Home e End vão ao começo e ao fim da semana. */
function offsetOf(key: string, day: string): number | null {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  switch (key) {
    case 'ArrowLeft':
      return -1
    case 'ArrowRight':
      return 1
    case 'ArrowUp':
      return -7
    case 'ArrowDown':
      return 7
    case 'Home':
      return -weekday
    case 'End':
      return 6 - weekday
    default:
      return null
  }
}

/**
 * A marca de uma conta no dia: a vencer é um anel vazado; a vencida, o ponto vermelho cheio. A forma separa as duas
 * também para quem não distingue as cores (na Cobre, o tom da marca e o vermelho ficam quase iguais).
 */
function BillDot({ bill }: { bill: 'a-vencer' | 'vencida' }) {
  return (
    <span
      aria-hidden="true"
      data-bill={bill}
      className={cn(
        'size-2 shrink-0 rounded-full',
        bill === 'vencida' ? 'bg-expense' : 'border-[1.5px] border-muted-foreground',
      )}
    />
  )
}

/**
 * O calendário do mês no Resumo: cada dia com o tom do gasto e os pontos das contas, e o painel do dia escolhido. As
 * contas são as fixas a confirmar do mês (`pending`, do resumo do mês) e a fatura de cada cartão que vence no mês. A
 * grade é uma parada só no Tab; as setas andam sem escolher, e o clique, o Enter ou o Espaço escolhem.
 */
export function MonthCalendar({
  month,
  today,
  pending,
  confirming,
  focusRef,
}: {
  month: string
  today: string
  /** As fixas a confirmar do mês (summary.pending). */
  pending: PendingOccurrence[]
  confirming: ConfirmFixaState
  /** Fica no dia que recebe o Tab: o "afterEmpty" das Pendências. */
  focusRef?: RefObject<HTMLButtonElement | null>
}) {
  const transactions = useTransactions({ month })
  const cards = useCards()
  const invoices = useMonthInvoices(month, cards.data)
  const hidden = useValuesHidden()
  const isCurrent = monthOf(today) === month
  const [selected, setSelected] = useState<string | null>(isCurrent ? today : null)
  const [focused, setFocused] = useState<string | null>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())

  // O escolhido e o do foco valem só no mês da tela (o Resumo troca o calendário a cada mês, pela `key`).
  const chosen = selected !== null && monthOf(selected) === month ? selected : null
  const active =
    focused !== null && monthOf(focused) === month ? focused : (chosen ?? (isCurrent ? today : `${month}-01`))

  function card(children: ReactNode) {
    return <SectionCard title="Calendário">{children}</SectionCard>
  }

  const failure = transactions.isError ? transactions.error : cards.isError ? cards.error : invoices.error
  if (transactions.isError || cards.isError || invoices.isError) {
    return card(
      <QueryError
        error={failure}
        onRetry={() => {
          if (transactions.isError) void transactions.refetch()
          if (cards.isError) void cards.refetch()
          if (invoices.isError) invoices.refetch()
        }}
      />,
    )
  }
  if (transactions.isPending || transactions.isPlaceholderData || invoices.data === undefined) {
    return card(<Skeleton className="h-72 w-full" />)
  }

  const spent = daySpending(transactions.data)
  const max = Math.max(0, ...spent.values())
  const bills = dayBills(month, pending, invoices.data, today)

  function onKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    // Alt+← volta a página, Ctrl+End vai ao fim dela: com um modificador, a tecla é do navegador.
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const offset = offsetOf(event.key, active)
    if (offset === null) return
    event.preventDefault()
    const next = moveWithinMonth(active, offset)
    setFocused(next)
    buttons.current.get(next)?.focus()
  }

  return card(
    <div className="grid gap-4 lg:grid-cols-[minmax(0,24rem)_1fr] lg:items-start">
      {/* No celular de 360 px, 1/7 do card dá 42 px: a grade avança na margem do card e os dias ficam sem espaço
          entre eles, para cada um ter os 44 px de toque. */}
      <div className="flex flex-col gap-3 max-sm:-mx-3">
        <table
          role="grid"
          aria-label={`Dias de ${formatMonthLabel(month)}`}
          className="w-full table-fixed border-collapse"
          onKeyDown={onKeyDown}
        >
          <thead>
            <tr>
              {WEEKDAYS.map(([short, long]) => (
                <th key={long} scope="col" className="pb-1 text-xs font-medium text-muted-foreground">
                  <span aria-hidden="true">{short}</span>
                  <span className="sr-only">{long}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {monthGrid(month).map((week) => (
              <tr key={week.find((day) => day !== null)}>
                {week.map((day, index) => {
                  if (day === null) return <td key={`vazio-${index}`} />
                  const cents = spent.get(day) ?? 0
                  // Com o olho fechado, um tom só: o espelho do "com gastos" que o leitor de tela ouve.
                  const level = hidden ? (cents > 0 ? HIDDEN_LEVEL : 0) : spendLevel(cents, max)
                  const dayBillList = bills.get(day) ?? []
                  const late = dayBillList.some((bill) => bill.overdue)
                  const coming = dayBillList.some((bill) => !bill.overdue)
                  return (
                    <td key={day} role="gridcell" aria-selected={day === chosen} className="p-0.5 max-sm:p-0">
                      <button
                        ref={(node) => {
                          if (node) buttons.current.set(day, node)
                          else buttons.current.delete(day)
                          if (focusRef && day === active) focusRef.current = node
                        }}
                        type="button"
                        tabIndex={day === active ? 0 : -1}
                        aria-label={dayLabel({
                          day,
                          today,
                          spentCents: cents,
                          bills: dayBillList,
                          hidden,
                          chosen: day === chosen,
                        })}
                        onClick={() => {
                          setSelected(day)
                          setFocused(day)
                        }}
                        onFocus={() => setFocused(day)}
                        className={cn(
                          'flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg py-1 outline-none motion-press hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                          day === chosen && 'bg-accent text-accent-foreground',
                        )}
                      >
                        <span
                          data-spend={level}
                          style={toneStyle(level)}
                          className={cn(
                            'grid size-8 place-items-center rounded-full text-sm tabular-nums',
                            day === today && 'font-semibold ring-2 ring-primary',
                          )}
                        >
                          {Number(day.slice(8))}
                        </span>
                        <span aria-hidden="true" className="flex h-2 gap-0.5">
                          {coming && <BillDot bill="a-vencer" />}
                          {late && <BillDot bill="vencida" />}
                        </span>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 px-2 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <BillDot bill="a-vencer" />A vencer
          </li>
          <li className="flex items-center gap-1.5">
            <BillDot bill="vencida" />
            Vencida
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-full" style={toneStyle(hidden ? HIDDEN_LEVEL : 3)} />
            {hidden ? 'Com gastos' : 'Mais gasto'}
          </li>
        </ul>
      </div>
      {chosen && (
        <DayPanel
          day={chosen}
          entries={transactions.data.filter((entry) => entry.date === chosen)}
          bills={bills.get(chosen) ?? []}
          confirming={confirming}
        />
      )}
    </div>,
  )
}
