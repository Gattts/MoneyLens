import { addDays, monthOf } from '@/lib/dates'
import { entryTone, formatCentsVisible } from '@/lib/money'
import type { Card, Invoice, PendingOccurrence, Transaction } from '@/lib/types'

/**
 * As regras do calendário do mês no Resumo: as semanas, o gasto de cada dia, as contas de cada dia e o nome do dia
 * para o leitor de tela. Datas em texto ISO ("2026-12-14"), sem passar pelo fuso.
 */

/** A cor de saída por cima do card, nos níveis 1, 2 e 3 (o 0 não pinta). A tela e o teste de contraste leem daqui. */
export const SPEND_MIX = [0.12, 0.24, 0.4] as const

export type SpendLevel = 0 | 1 | 2 | 3

const pad = (value: number) => String(value).padStart(2, '0')
const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })

/** As semanas do mês, de domingo a sábado; `null` nos dias de fora do mês. */
export function monthGrid(month: string): (string | null)[][] {
  const [year, monthNumber] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const cells: (string | null)[] = Array.from({ length: first }, () => null)
  for (let day = 1; day <= days; day++) cells.push(`${month}-${pad(day)}`)
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let start = 0; start < cells.length; start += 7) weeks.push(cells.slice(start, start + 7))
  return weeks
}

/**
 * A soma das saídas de cada dia, como em Lançamentos: a compra no cartão conta no dia da compra, e o aporte na Poupança
 * não é gasto. O estorno abate; o dia nunca fica abaixo de 0.
 */
export function daySpending(
  entries: Pick<Transaction, 'date' | 'kind' | 'bucket' | 'amount_cents'>[],
): Map<string, number> {
  const sums = new Map<string, number>()
  for (const entry of entries) {
    if (entryTone(entry) !== 'expense') continue
    sums.set(entry.date, (sums.get(entry.date) ?? 0) + entry.amount_cents)
  }
  for (const [day, cents] of sums) if (cents < 0) sums.set(day, 0)
  return sums
}

/** De 1 a 3, pelo dia de maior gasto do mês (`max`); 0 sem gasto. */
export function spendLevel(cents: number, max: number): SpendLevel {
  if (cents <= 0 || max <= 0) return 0
  return Math.min(3, Math.max(1, Math.ceil((cents / max) * 3))) as SpendLevel
}

/** A fatura de um cartão que vence no mês (a mesma do card Cartões do Resumo). */
interface MonthInvoice {
  card: Card
  invoice: Invoice
}

export type Bill =
  | { kind: 'fixa'; key: string; occurrence: PendingOccurrence; overdue: boolean }
  | { kind: 'invoice'; key: string; card: Card; invoice: Invoice; overdue: boolean }

/** O dia da fatura no calendário: a data impressa, ou o dia do banco quando só ele cai no mês. */
function invoiceDay(month: string, invoice: Invoice): string | null {
  if (monthOf(invoice.shown_due_date) === month) return invoice.shown_due_date
  if (monthOf(invoice.due_date) === month) return invoice.due_date
  return null
}

/**
 * As contas de cada dia do mês: as fixas a confirmar (de entrada ou de saída, no cartão ou não) e as faturas que
 * vencem no dia, pela data impressa. Fatura paga, ou sem nada a pagar, fica de fora. A conta de antes de `today` é
 * vencida. No dia, as faturas vêm primeiro, depois as fixas pela descrição.
 */
export function dayBills(
  month: string,
  pending: PendingOccurrence[],
  invoices: MonthInvoice[],
  today: string,
): Map<string, Bill[]> {
  const byDay = new Map<string, Bill[]>()
  const add = (day: string, bill: Bill) => byDay.set(day, [...(byDay.get(day) ?? []), bill])
  for (const { card, invoice } of invoices) {
    const day = invoiceDay(month, invoice)
    const paid = invoice.status === 'paid' || invoice.status === 'paid_before_tracking'
    if (day === null || paid || invoice.remaining_cents <= 0) continue
    add(day, { kind: 'invoice', key: `fatura:${card.id}:${invoice.month}`, card, invoice, overdue: day < today })
  }
  const fixas = pending
    .filter((occurrence) => monthOf(occurrence.date) === month)
    .sort((a, b) => a.description.localeCompare(b.description, 'pt-BR'))
  for (const occurrence of fixas) {
    const key = `fixa:${occurrence.rule_id}:${occurrence.date}`
    add(occurrence.date, { kind: 'fixa', key, occurrence, overdue: occurrence.date < today })
  }
  return byDay
}

/**
 * O nome do dia para o leitor de tela: "14 de dezembro, hoje, escolhido: R$ 120,00 em gastos, 1 conta a vencer,
 * 1 entrada a receber". A fixa de entrada (o salário) não é conta: fica "1 entrada a receber", ou "1 entrada atrasada"
 * depois do dia. Com o olho fechado (`hidden`), o valor sai e fica "com gastos".
 */
export function dayLabel({
  day,
  today,
  spentCents,
  bills,
  hidden,
  chosen = false,
}: {
  day: string
  today: string
  spentCents: number
  bills: Bill[]
  hidden: boolean
  /** O dia aberto no painel: o leitor de tela ouve ", escolhido" (o aria-selected fica na célula, e o foco no botão). */
  chosen?: boolean
}): string {
  const [year, month, date] = day.split('-').map(Number)
  const name = `${date} de ${monthName.format(new Date(Date.UTC(year, month - 1, 1)))}${day === today ? ', hoje' : ''}${chosen ? ', escolhido' : ''}`
  const parts: string[] = []
  if (spentCents > 0) parts.push(hidden ? 'com gastos' : `${formatCentsVisible(spentCents)} em gastos`)
  const isIncome = (bill: Bill) => bill.kind === 'fixa' && bill.occurrence.kind === 'income'
  const counts: [boolean, boolean, string, string][] = [
    [false, false, 'conta a vencer', 'contas a vencer'],
    [true, false, 'conta vencida', 'contas vencidas'],
    [false, true, 'entrada a receber', 'entradas a receber'],
    [true, true, 'entrada atrasada', 'entradas atrasadas'],
  ]
  for (const [overdue, income, one, many] of counts) {
    const total = bills.filter((bill) => bill.overdue === overdue && isIncome(bill) === income).length
    if (total > 0) parts.push(`${total} ${total === 1 ? one : many}`)
  }
  return parts.length > 0 ? `${name}: ${parts.join(', ')}` : name
}

/** O dia `days` dias depois de `day`, sem sair do mês: preso no primeiro ou no último dia (as setas do calendário). */
export function moveWithinMonth(day: string, days: number): string {
  const moved = addDays(day, days)
  if (monthOf(moved) === monthOf(day)) return moved
  const [year, month] = day.split('-').map(Number)
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return days < 0 ? `${monthOf(day)}-01` : `${monthOf(day)}-${pad(last)}`
}
