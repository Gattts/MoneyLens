import { isOverdueInvoice } from '@/features/dashboard/leftover-labels'
import { addDays, formatDayMonth } from '@/lib/dates'
import type { Leftover, LeftoverItem, PendingFixa, Transaction } from '@/lib/types'

/** "Para resolver" mostra até 4 linhas; o resto fica atrás de "Ver mais N". */
export const RESOLVE_ROWS = 4

/** Os lançamentos com a data do dia. */
export function entriesOn(list: Transaction[], day: string): Transaction[] {
  return list.filter((entry) => entry.date === day)
}

/** Os últimos lançados, pela ordem em que foram criados: os de `id` maior primeiro. */
export function latestEntries(list: Transaction[], count = 3): Transaction[] {
  return [...list].sort((a, b) => b.id - a.id).slice(0, count)
}

export type ResolveRow =
  | { kind: 'fixa'; key: string; fixa: PendingFixa; late: boolean }
  | { kind: 'overdue' | 'upcoming'; key: string; item: LeftoverItem }

const invoiceKey = (item: LeftoverItem) => `fatura:${item.card_id}:${item.invoice_month}`

/**
 * O que resolver hoje: as fixas a confirmar até hoje (`pending_until_today`, que não depende do saldo), as faturas
 * vencidas sem pagamento e as que o banco cobra nos próximos 7 dias, contando o sétimo. Fatura já toda antecipada
 * (nada a pagar) fica de fora. As atrasadas vêm primeiro; depois, por data.
 */
export function toResolve(leftover: Leftover, today: string): ResolveRow[] {
  const until = addDays(today, 7)
  const dated: { row: ResolveRow; late: boolean; date: string }[] = []
  for (const fixa of leftover.pending_until_today) {
    const late = fixa.date < today
    dated.push({ row: { kind: 'fixa', key: `fixa:${fixa.rule_id}:${fixa.date}`, fixa, late }, late, date: fixa.date })
  }
  for (const item of leftover.items) {
    if (item.kind !== 'invoice' || !item.due_date) continue
    if (isOverdueInvoice(item)) {
      dated.push({ row: { kind: 'overdue', key: invoiceKey(item), item }, late: true, date: item.due_date })
    } else if (item.due_date >= today && item.due_date <= until && item.amount_cents !== 0) {
      dated.push({ row: { kind: 'upcoming', key: invoiceKey(item), item }, late: false, date: item.due_date })
    }
  }
  // `sort` é estável: em data igual, fica a ordem de entrada.
  return dated.sort((a, b) => Number(b.late) - Number(a.late) || a.date.localeCompare(b.date)).map(({ row }) => row)
}

/** "era para 20/11" na fixa atrasada; "hoje" na de hoje. */
export function fixaDetail(fixa: PendingFixa, today: string): string {
  return fixa.date < today ? `era para ${formatDayMonth(fixa.date)}` : 'hoje'
}

/**
 * O detalhe de uma fatura de "Para resolver". `item.due_date` é o dia em que o banco cobra; a data impressa
 * (`shownDueDate`) vem da fatura, e o dia do banco só aparece quando difere dela. Sem a data impressa (a chamada
 * falhou), fica só o dia do banco.
 */
export function invoiceDetail(
  row: { kind: 'overdue' | 'upcoming'; item: LeftoverItem },
  shownDueDate: string | null,
): string {
  const due = row.item.due_date ?? row.item.date
  const bank = formatDayMonth(due)
  const differs = shownDueDate !== null && shownDueDate !== due
  if (row.kind === 'upcoming') {
    if (shownDueDate === null) return `o banco cobra em ${bank}`
    return `vence ${formatDayMonth(shownDueDate)}${differs ? ` · o banco cobra em ${bank}` : ''}`
  }
  const state = row.item.status === 'partially_paid' ? 'paga em parte' : 'sem pagamento registrado'
  if (shownDueDate === null) return `${state} · o banco cobrou em ${bank}`
  return `venceu em ${formatDayMonth(shownDueDate)}, ${state}${differs ? ` · o banco cobrou em ${bank}` : ''}`
}
