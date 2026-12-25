import type { SpendingLimit } from '@/lib/types'

/**
 * Como os tetos do mês estão, para a frase do título: quantos dentro (abaixo de 90%), perto (de 90% até menos de
 * 100%) e passados (a partir de 100%), com os mesmos limiares da barra, e quanto ainda cabe somando o que sobra em
 * cada um. Teto inativo (por % num mês sem renda, ou de categoria arquivada) fica fora, como nos avisos.
 */
export function limitsSummary(limits: SpendingLimit[]): {
  inside: number
  near: number
  over: number
  freeCents: number
} {
  const summary = { inside: 0, near: 0, over: 0, freeCents: 0 }
  for (const limit of limits) {
    if (!limit.active) continue
    if (limit.percent >= 100) summary.over += 1
    else if (limit.percent >= 90) summary.near += 1
    else summary.inside += 1
    summary.freeCents += Math.max(limit.amount_cents - limit.spent_cents, 0)
  }
  return summary
}
