import type { CardRule } from '@/lib/types'

/**
 * A regra do cartão em palavras: "fecha dia 6 e vence dia 13 (ou no dia útil seguinte)". O fechamento pode ser
 * um dia fixo ou uma distância do vencimento: do dia em que o banco cobra ("do vencimento") ou do dia do
 * contrato ("do dia 12").
 */
export function ruleText(rule: CardRule): string {
  const shift = rule.due_shift === 'previous' ? 'anterior' : 'seguinte'
  const due = `vence dia ${rule.due_day} (ou no dia útil ${shift})`
  if (rule.closing_day !== null) return `fecha dia ${rule.closing_day} e ${due}`
  const from = rule.gap_from === 'contract' ? `do dia ${rule.due_day}` : 'do vencimento'
  const days = rule.closing_gap === 1 ? '1 dia' : `${rule.closing_gap} dias`
  return `fecha ${days} antes ${from} e ${due}`
}
