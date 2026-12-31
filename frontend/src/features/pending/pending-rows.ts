import { isOverdueInvoice } from '@/features/dashboard/leftover-labels'
import { addDays, formatDayMonth } from '@/lib/dates'
import type { Bucket, Kind, Leftover, LeftoverItem, PendingFixa, PendingOccurrence } from '@/lib/types'

/** As Pendências mostram até 4 linhas; o resto fica atrás de "Ver mais N pendências". */
export const PENDING_ROWS = 4

/** O valor com sinal: a saída fica negativa (`PendingOccurrence` guarda o valor positivo e o `kind`). */
export function signedCents(entry: { kind: Kind; amount_cents: number }): number {
  return entry.kind === 'expense' ? -entry.amount_cents : entry.amount_cents
}

/** O grupo de cada regra a confirmar, pelo `rule_id`, das listas dadas (o resumo do mês atual e o do anterior). */
export function bucketsOf(lists: PendingOccurrence[][]): Map<number, Bucket | null> {
  return new Map(lists.flat().map((occurrence) => [occurrence.rule_id, occurrence.bucket]))
}

export type PendingRow =
  | { kind: 'fixa'; key: string; fixa: PendingFixa; bucket: Bucket | null; late: boolean }
  | { kind: 'cardFixa'; key: string; occurrence: PendingOccurrence; late: boolean }
  | { kind: 'overdue' | 'upcoming'; key: string; item: LeftoverItem }

const invoiceKey = (item: LeftoverItem) => `fatura:${item.card_id}:${item.invoice_month}`

/**
 * As fixas no cartão a confirmar com data até hoje, das listas dadas (o resumo do mês atual e o do anterior), sem
 * repetir. O `pending_until_today` do "Vai sobrar" só tem as de fora do cartão, que mexem no saldo.
 */
export function cardFixasUntil(today: string, lists: PendingOccurrence[][]): PendingOccurrence[] {
  const seen = new Set<string>()
  const result: PendingOccurrence[] = []
  for (const occurrence of lists.flat()) {
    const key = `${occurrence.rule_id}:${occurrence.date}`
    if (occurrence.payment_method !== 'credit_card' || occurrence.date > today || seen.has(key)) continue
    seen.add(key)
    result.push(occurrence)
  }
  return result
}

/**
 * O que resolver hoje: as fixas a confirmar até hoje (`pending_until_today`, que não depende do saldo), as fixas no
 * cartão até hoje (`cardFixas`, de `cardFixasUntil`), as faturas vencidas sem pagamento e as que o banco cobra nos
 * próximos 7 dias, contando o sétimo. Fatura já toda antecipada (nada a pagar) fica de fora. A fatura vencida vem
 * primeiro, porque cobra juros e não pode ficar atrás do "Ver mais"; depois, as fixas atrasadas; depois, por data.
 * O `pending_until_today` não diz o grupo da fixa: `buckets` (de `bucketsOf`) o traz dos resumos, para o aporte na
 * Poupança sair na cor dela; sem a regra ali, a fixa fica sem grupo.
 */
export function pendingRows(
  leftover: Leftover,
  cardFixas: PendingOccurrence[],
  today: string,
  buckets: ReadonlyMap<number, Bucket | null> = new Map(),
): PendingRow[] {
  const until = addDays(today, 7)
  // `rank`: 0 para a fatura vencida, 1 para a fixa atrasada, 2 para o resto.
  const dated: { row: PendingRow; rank: number; date: string }[] = []
  for (const fixa of leftover.pending_until_today) {
    const late = fixa.date < today
    const row: PendingRow = {
      kind: 'fixa',
      key: `fixa:${fixa.rule_id}:${fixa.date}`,
      fixa,
      bucket: buckets.get(fixa.rule_id) ?? null,
      late,
    }
    dated.push({ row, rank: late ? 1 : 2, date: fixa.date })
  }
  for (const occurrence of cardFixas) {
    const late = occurrence.date < today
    const key = `fixaCartao:${occurrence.rule_id}:${occurrence.date}`
    dated.push({ row: { kind: 'cardFixa', key, occurrence, late }, rank: late ? 1 : 2, date: occurrence.date })
  }
  for (const item of leftover.items) {
    if (item.kind !== 'invoice' || !item.due_date) continue
    if (isOverdueInvoice(item)) {
      dated.push({ row: { kind: 'overdue', key: invoiceKey(item), item }, rank: 0, date: item.due_date })
    } else if (item.due_date >= today && item.due_date <= until && item.amount_cents !== 0) {
      dated.push({ row: { kind: 'upcoming', key: invoiceKey(item), item }, rank: 2, date: item.due_date })
    }
  }
  // `sort` é estável: no mesmo grupo e na mesma data, fica a ordem de entrada.
  return dated.sort((a, b) => a.rank - b.rank || a.date.localeCompare(b.date)).map(({ row }) => row)
}

/** "era para 20/11" na fixa atrasada; "hoje" na de hoje. */
export function fixaDetail(fixa: { date: string }, today: string): string {
  return fixa.date < today ? `era para ${formatDayMonth(fixa.date)}` : 'hoje'
}

/**
 * O detalhe de uma fatura das Pendências. `item.due_date` é o dia em que o banco cobra; a data impressa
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
