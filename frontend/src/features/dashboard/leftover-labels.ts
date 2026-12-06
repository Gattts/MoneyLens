import { formatDayMonth } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import type { Leftover, LeftoverItem, PendingFixa } from '@/lib/types'

/** O card mostra até 10 linhas; o resto fica atrás de "Ver mais N". */
export const VISIBLE_ROWS = 10

export function cycleTitle(leftover: Leftover): string {
  return leftover.salary ? 'Até o próximo salário' : 'Até o fim do mês'
}

export function itemName(item: LeftoverItem): string {
  if (item.kind === 'invoice') {
    return item.paid_by_other ? `Sua parte da fatura do ${item.name}` : `Fatura do ${item.name}`
  }
  if (item.kind === 'payment') return `Pagamento da fatura do ${item.name}`
  return item.name
}

/** Fatura que o banco já cobrou sem pagamento (ou com pagamento em parte) registrado: entra hoje. */
export function isOverdueInvoice(item: LeftoverItem): boolean {
  const unpaid = item.status === 'overdue' || item.status === 'partially_paid'
  return item.kind === 'invoice' && unpaid && item.due_date != null && item.due_date < item.date
}

/** Fixa ainda a confirmar cuja data da agenda já passou: entra hoje, e o card a confirma ali mesmo. */
export function isLateFixa(item: LeftoverItem): boolean {
  return (
    item.kind === 'recurring' && item.rule_id != null && item.scheduled_date != null && item.scheduled_date < item.date
  )
}

export function itemDetail(item: LeftoverItem): string | null {
  if (isLateFixa(item) && item.scheduled_date) {
    return `era para ${formatDayMonth(item.scheduled_date)}, ainda não confirmada`
  }
  if (item.kind !== 'invoice') return null
  if (isOverdueInvoice(item) && item.due_date) {
    const due = formatDayMonth(item.due_date)
    return item.status === 'partially_paid'
      ? `venceu em ${due}, paga em parte`
      : `venceu em ${due}, sem pagamento registrado`
  }
  if (item.status === 'open' && item.closing_date) {
    const prepaid = (item.prepaid_cents ?? 0) > 0 ? ' · já antecipado' : ''
    return `fecha ${formatDayMonth(item.closing_date)}${prepaid}`
  }
  return null
}

/** "07/12 · Fatura do PicPay · -R$ 300,00", mais " · fica R$ 300,00" quando há saldo informado. */
export function itemLine(item: LeftoverItem): string {
  const line = `${formatDayMonth(item.date)} · ${itemName(item)} · ${formatCents(item.amount_cents)}`
  return item.balance_after_cents == null ? line : `${line} · fica ${formatCents(item.balance_after_cents)}`
}

export function footerText(leftover: Leftover): string {
  const end = leftover.end_cents ?? 0
  const until = formatDayMonth(leftover.horizon)
  return end >= 0 ? `Vai sobrar ${formatCents(end)} até ${until}` : `Vai faltar ${formatCents(-end)} até ${until}`
}

export function negativeText(leftover: Leftover): string | null {
  if ((leftover.today_cents ?? 0) < 0) return 'Já está negativo'
  if (leftover.first_negative) return `Fica negativo em ${formatDayMonth(leftover.first_negative.date)}`
  return null
}

export function outflowText(leftover: Leftover): string {
  const until = formatDayMonth(leftover.horizon)
  return `Até ${until} ainda saem ${formatCents(leftover.outflow_cents)} em faturas, fixas e lançamentos.`
}

export function nothingText(leftover: Leftover): string {
  return `Nada a pagar até ${formatDayMonth(leftover.horizon)}.`
}

/** O lembrete do saldo antigo; a data é a do último salário, nunca a do próximo. */
export function staleText(leftover: Leftover): string | null {
  const balance = leftover.balance
  if (!balance?.stale) return null
  const since = `Seu saldo é de ${formatDayMonth(balance.as_of)}`
  const last = leftover.salary?.last_date
  if (last && last <= balance.as_of) {
    // Antigo porque o salário foi confirmado depois de o saldo ser salvo, com uma data de até o dia dele.
    return (
      `O salário de ${formatDayMonth(last)} foi confirmado depois do seu saldo de ${formatDayMonth(balance.as_of)}. ` +
      'Se ele entrou depois que você informou o saldo, atualize para a conta ficar certa.'
    )
  }
  return last
    ? `${since}, antes do salário de ${formatDayMonth(last)}. Atualize para a conta ficar certa.`
    : `${since}. Atualize para a conta ficar certa.`
}

/** Fixas a confirmar que vão contar como já dentro do saldo de `asOf`: depois do saldo anterior e até a data. */
export function fixasInside(leftover: Leftover, asOf: string): PendingFixa[] {
  const previous = leftover.balance?.as_of
  return leftover.pending_until_today.filter((fixa) => fixa.date <= asOf && (!previous || fixa.date > previous))
}

export function fixasInsideText(fixas: PendingFixa[]): string {
  const signed = (cents: number) => (cents > 0 ? `+${formatCents(cents)}` : formatCents(cents))
  const parts = fixas.map((fixa) => `${fixa.description} ${formatDayMonth(fixa.date)} ${signed(fixa.amount_cents)}`)
  return `Contam como já dentro deste saldo: ${parts.join(' · ')}.`
}

export interface LeftoverStat {
  title: string
  cents: number
  tone: 'neutral' | 'danger'
  hint: string
  hintDanger: boolean
}

/**
 * O 4º número do Painel. Com saldo informado: "Vai sobrar/faltar até DD/MM" (o "faltar" sem sinal, em vermelho). A
 * dica é "Já está negativo" se o saldo de hoje já é negativo; senão "Fica negativo em DD/MM" se o fim é positivo mas
 * algum dia fica negativo; senão o resultado do mês. Sem projeção ou sem saldo, fica o "Resultado do mês" de antes.
 */
export function leftoverStat(leftover: Leftover | undefined, resultCents: number, realizedCents: number): LeftoverStat {
  if (!leftover?.balance || leftover.end_cents == null) {
    return {
      title: 'Resultado do mês',
      cents: resultCents,
      tone: 'neutral',
      hint: `Realizado até agora: ${formatCents(realizedCents)}`,
      hintDanger: false,
    }
  }
  const end = leftover.end_cents
  const until = formatDayMonth(leftover.horizon)
  let hint = `Resultado do mês: ${formatCents(resultCents)}`
  let hintDanger = false
  if ((leftover.today_cents ?? 0) < 0) {
    hint = 'Já está negativo'
    hintDanger = true
  } else if (end >= 0 && leftover.first_negative) {
    hint = `Fica negativo em ${formatDayMonth(leftover.first_negative.date)}`
    hintDanger = true
  }
  return end >= 0
    ? { title: `Vai sobrar até ${until}`, cents: end, tone: 'neutral', hint, hintDanger }
    : { title: `Vai faltar até ${until}`, cents: -end, tone: 'danger', hint, hintDanger }
}
