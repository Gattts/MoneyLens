import { daysUntil, formatDayMonth, formatMonthAbbr, todayIso } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import type { Notice, NoticeKind } from '@/lib/types'

/** Lembretes que também entram no aviso do topo do Painel e no aviso rápido (os de 1 a 2 dias ficam só no sino). */
export const HIGHLIGHTED_KINDS: NoticeKind[] = [
  'invoice_due_today',
  'invoice_overdue',
  'recurring_due_today',
  'recurring_overdue',
]

/** "amanhã" ou "em 2 dias": o servidor já decidiu que faltam 1 ou 2 dias; aqui só se escolhe a palavra. */
function soon(dueDate: string, today: string): string {
  return daysUntil(dueDate, today) >= 2 ? 'em 2 dias' : 'amanhã'
}

/** O texto de um aviso, como aparece no sino, no Painel e no aviso rápido. */
export function noticeMessage(notice: Notice, today = todayIso()): string {
  const data = notice.data
  const amount = formatCents(data.amount_cents ?? 0)
  const due = data.due_date ?? today
  const card = data.card_name ?? ''
  const description = data.description ?? ''
  // Resolvido (pago ou confirmado), o lembrete fica no histórico com a data, não com "amanhã" ou "hoje".
  const resolved = notice.closed_at !== null
  const onDate = `em ${formatDayMonth(due)}`
  switch (notice.kind) {
    case 'invoice_due_soon':
      return `Fatura do ${card} vence ${resolved ? onDate : soon(due, today)}: ${amount}`
    case 'invoice_due_today':
      return `Fatura do ${card} vence ${resolved ? onDate : 'hoje'}: ${amount}`
    case 'invoice_overdue':
      return `Fatura do ${card} venceu em ${formatDayMonth(due)} sem pagamento: faltam ${amount}`
    case 'recurring_due_soon':
      return `${description} vence ${resolved ? onDate : soon(due, today)}: ${amount}`
    case 'recurring_due_today':
      return `${description} vence ${resolved ? onDate : 'hoje'}`
    case 'recurring_overdue':
      return `${description} (${formatDayMonth(due)}) ainda não foi confirmado`
    case 'duplicate_charge': {
      const [first, second] = (data.dates ?? []).map(formatDayMonth)
      const when = first === second ? `duas vezes em ${first}` : `em ${first} e ${second}`
      const where = data.card_name ? ` (${data.card_name})` : ''
      return `Possível cobrança duplicada: ${description} ${amount} ${when}${where}`
    }
    case 'price_increase': {
      const previous = data.previous_cents ?? 0
      const rise = formatCents((data.amount_cents ?? 0) - previous)
      const before = `${formatCents(previous)} em ${formatMonthAbbr(data.previous_month ?? '')}`
      return `${description} subiu: ${before} → ${amount} em ${formatMonthAbbr(data.month ?? '')} (+${rise})`
    }
    case 'new_recurring': {
      const [first, second, third] = (data.months ?? []).map(formatMonthAbbr)
      return `${description} aparece todo mês: ${amount} em ${first}, ${second} e ${third}. Virar fixa?`
    }
  }
}
