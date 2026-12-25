import { daysUntil, formatDayMonth, formatMonthAbbr, todayIso } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import type { Notice, NoticeKind } from '@/lib/types'

/**
 * Avisos que também entram no aviso do topo do Painel e no aviso rápido. Os lembretes de 1 a 2 dias e o "Vai sobrar
 * pouco" ficam só no sino.
 */
export const HIGHLIGHTED_KINDS: NoticeKind[] = [
  'invoice_due_today',
  'invoice_overdue',
  'recurring_due_today',
  'recurring_overdue',
  'leftover_short',
]

/** "amanhã" ou "em 2 dias": o servidor já decidiu que faltam 1 ou 2 dias; aqui só se escolhe a palavra. */
function soon(dueDate: string, today: string): string {
  return daysUntil(dueDate, today) >= 2 ? 'em 2 dias' : 'amanhã'
}

/** "Vai faltar dinheiro": o primeiro dia em que o saldo fica negativo e o que levou a isso. */
function shortMessage(data: Notice['data'], today: string): string {
  const day = data.negative_on ?? today
  const when = day === today ? 'hoje' : `em ${formatDayMonth(day)}`
  // Nenhum valor leva sinal: o saldo abaixo de zero vira "R$ X no vermelho".
  const cents = data.balance_cents ?? 0
  const balance = cents < 0 ? `${formatCents(-cents)} no vermelho` : formatCents(cents)
  const card = data.card_name ?? ''
  const invoice = `${data.paid_by_other ? 'sua parte da fatura' : 'fatura'} do ${card}`
  switch (data.item_kind) {
    case 'balance':
      return `Vai faltar dinheiro ${when}: o saldo já está ${balance}`
    case 'invoice': {
      if (!data.overdue) return `Vai faltar dinheiro ${when}: depois da ${invoice}, o saldo fica ${balance}`
      const due = formatDayMonth(data.due_date ?? day)
      return `Vai faltar dinheiro ${when}: a ${invoice} que venceu em ${due} está sem pagamento registrado, e o saldo fica ${balance}`
    }
    case 'payment':
      return `Vai faltar dinheiro ${when}: depois do pagamento da fatura do ${card}, o saldo fica ${balance}`
    default:
      return `Vai faltar dinheiro ${when}: depois de ${data.description ?? ''}, o saldo fica ${balance}`
  }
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
      const rise = formatCents(Math.abs((data.amount_cents ?? 0) - previous))
      const before = `${formatCents(previous)} em ${formatMonthAbbr(data.previous_month ?? '')}`
      return `${description} subiu: ${before} → ${amount} em ${formatMonthAbbr(data.month ?? '')} (${rise} a mais)`
    }
    case 'new_recurring': {
      const [first, second, third] = (data.months ?? []).map(formatMonthAbbr)
      const months = `${first}, ${second} e ${third}`
      // O ponto da abreviação ("nov.") já fecha a frase; sem ele (maio), a frase ganha o seu.
      return `${description} aparece todo mês: ${amount} em ${months}${months.endsWith('.') ? '' : '.'} Virar fixa?`
    }
    case 'leftover_short':
      return shortMessage(data, today)
    case 'leftover_low':
      return `Vai sobrar pouco até ${formatDayMonth(data.horizon ?? today)}: ${amount}`
  }
}
