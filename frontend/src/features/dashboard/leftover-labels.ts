import { currentMonth, formatDayMonth, formatMonthName } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import type { Leftover, LeftoverItem, PendingFixa } from '@/lib/types'

/** O card mostra até 10 linhas; o resto fica atrás de "Ver mais N". */
export const VISIBLE_ROWS = 10

export function cycleTitle(leftover: Leftover): string {
  return leftover.salary ? 'Até o próximo salário' : 'Até o fim do mês'
}

/** O nome de uma fatura: "Fatura do Nubank", ou "Sua parte da fatura do Nubank" no cartão que outra pessoa paga. */
export function invoiceName(cardName: string, paidByOther: boolean | null | undefined): string {
  return paidByOther ? `Sua parte da fatura do ${cardName}` : `Fatura do ${cardName}`
}

/**
 * O nome que o leitor de tela ouve no "Marcar como paga": diz de qual fatura é, porque o botão fica longe do nome da
 * linha. Começa pelo texto visível, para quem usa comando de voz.
 */
export function payInvoiceLabel(cardName: string, paidByOther: boolean | null | undefined): string {
  return paidByOther
    ? `Marcar como paga a sua parte da fatura do ${cardName}`
    : `Marcar como paga a fatura do ${cardName}`
}

export function itemName(item: LeftoverItem): string {
  if (item.kind === 'invoice') return invoiceName(item.name, item.paid_by_other)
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

export interface LeftoverStat {
  title: string
  cents: number
  /** `result`: segue o sinal; `danger`: a falta, já sem sinal, sai como saída. */
  tone: 'result' | 'danger'
  /** O rótulo da dica; quando ela tem valor (`hintCents`), ele vem depois de ": ", com a seta pelo sinal. */
  hint: string
  hintCents: number | null
  hintDanger: boolean
  /**
   * A frase do título do Resumo: o valor entra entre `before` e `after`. `saysDirection`: a frase já diz se sobra
   * ou falta ("Sobraram", "Vai faltar"), e o leitor de tela não ouve "entrada" ou "saída" de novo.
   */
  sentence: { before: string; after: string; saysDirection: boolean }
}

/**
 * O 4º número do Painel. Com saldo informado: "Vai sobrar/faltar até DD/MM" (o "faltar" sem sinal, em vermelho). A
 * dica é "Já está negativo" se o saldo de hoje já é negativo; senão "Fica negativo em DD/MM" se o fim é positivo mas
 * algum dia fica negativo; senão o resultado do mês. Sem projeção ou sem saldo, fica o "Resultado do mês" de antes.
 */
export function leftoverStat(
  leftover: Leftover | undefined,
  resultCents: number,
  realizedCents: number,
  month: string,
  current: string = currentMonth(),
): LeftoverStat {
  if (!leftover?.balance || leftover.end_cents == null) {
    // Mês que já passou: o resultado é o que sobrou (ou faltou). No mês atual ou num futuro, ainda é um resultado.
    const sentence =
      month < current
        ? {
            before: resultCents >= 0 ? 'Sobraram ' : 'Faltaram ',
            after: ` em ${formatMonthName(month, current)}.`,
            saysDirection: true,
          }
        : { before: 'Resultado do mês: ', after: '.', saysDirection: false }
    return {
      title: 'Resultado do mês',
      cents: resultCents,
      tone: 'result',
      hint: 'Realizado até agora',
      hintCents: realizedCents,
      hintDanger: false,
      sentence,
    }
  }
  const end = leftover.end_cents
  const until = formatDayMonth(leftover.horizon)
  let hint = 'Resultado do mês'
  let hintCents: number | null = resultCents
  let hintDanger = false
  if ((leftover.today_cents ?? 0) < 0) {
    hint = 'Já está negativo'
    hintCents = null
    hintDanger = true
  } else if (end >= 0 && leftover.first_negative) {
    hint = `Fica negativo em ${formatDayMonth(leftover.first_negative.date)}`
    hintCents = null
    hintDanger = true
  }
  return end >= 0
    ? {
        title: `Vai sobrar até ${until}`,
        cents: end,
        tone: 'result',
        hint,
        hintCents,
        hintDanger,
        sentence: { before: 'Vai sobrar ', after: ` até ${until}.`, saysDirection: true },
      }
    : {
        title: `Vai faltar até ${until}`,
        cents: -end,
        tone: 'danger',
        hint,
        hintCents,
        hintDanger,
        sentence: { before: 'Vai faltar ', after: ` até ${until}.`, saysDirection: true },
      }
}

/**
 * A frase da Hoje: a mesma do título do Resumo (`leftoverStat`), com o valor entre `before` e `after`. `danger` é a
 * falta, que sai como saída. Sem saldo informado, ou sem o fim calculado, não há frase.
 */
export function endSentence(
  leftover: Leftover,
): { before: string; after: string; cents: number; danger: boolean } | null {
  if (!leftover.balance || leftover.end_cents == null) return null
  const { sentence, cents, tone } = leftoverStat(leftover, 0, 0, currentMonth())
  return { before: sentence.before, after: sentence.after, cents, danger: tone === 'danger' }
}
