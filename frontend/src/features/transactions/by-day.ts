import { addDays, formatWeekdayDayMonth } from '@/lib/dates'
import { entryTone } from '@/lib/money'
import type { Transaction } from '@/lib/types'

/** Um dia da lista de Lançamentos: o título, quanto saiu (ou entrou) nele e as linhas, na ordem do servidor. */
export interface DayGroup {
  date: string
  label: string
  total: { kind: 'expense' | 'income'; cents: number } | null
  rows: Transaction[]
}

function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoje'
  if (date === addDays(today, -1)) return 'Ontem'
  return formatWeekdayDayMonth(date)
}

/**
 * Separa as linhas por dia (a data da compra), na ordem em que chegam: a do servidor, do mais novo para o mais antigo.
 * O total do dia são as saídas listadas, sem o aporte na Poupança (como o chip "Saiu"); num dia sem saída, o que
 * entrou; num dia só com aporte, nenhum. Com um filtro ligado, `rows` já vem filtrado: o total conta só o listado.
 */
export function groupByDay(rows: Transaction[], today: string): DayGroup[] {
  const byDate = new Map<string, Transaction[]>()
  for (const row of rows) {
    const day = byDate.get(row.date)
    if (day) day.push(row)
    else byDate.set(row.date, [row])
  }
  return [...byDate].map(([date, dayRows]) => {
    const sum = (tone: 'expense' | 'income') =>
      dayRows.filter((row) => entryTone(row) === tone).reduce((total, row) => total + row.amount_cents, 0)
    const expense = sum('expense')
    const income = sum('income')
    const total =
      expense > 0
        ? { kind: 'expense' as const, cents: expense }
        : income > 0
          ? { kind: 'income' as const, cents: income }
          : null
    return { date, label: dayLabel(date, today), total, rows: dayRows }
  })
}
