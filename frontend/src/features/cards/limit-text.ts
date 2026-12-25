import { formatCents } from '@/lib/money'
import type { Card } from '@/lib/types'

import { invoiceTotalText } from './invoice-status'

type LimitFields = Pick<Card, 'limit_cents' | 'used_cents' | 'available_cents'>

/**
 * O que resta do limite, sem "-R$": "disponível R$ 300,00" ou, com a fatura acima do limite, "passou R$ 50,00 do
 * limite". Sem limite cadastrado (0), não há o que sobrar nem passar: só o usado, ou o crédito que sobrou.
 */
export function availableText(card: LimitFields): string {
  if (card.limit_cents === 0)
    return card.used_cents < 0 ? invoiceTotalText(card.used_cents) : `${formatCents(card.used_cents)} usados`
  if (card.available_cents < 0) return `passou ${formatCents(-card.available_cents)} do limite`
  return `disponível ${formatCents(card.available_cents)}`
}

/**
 * A linha embaixo da barra em Cartões: "R$ 200,00 de R$ 500,00 · disponível R$ 300,00"; sem limite, só o usado.
 * Com crédito sobrando, nada foi usado: "crédito de R$ 50,00 · disponível R$ 5.050,00".
 */
export function limitDetail(card: LimitFields): string {
  if (card.limit_cents === 0) return availableText(card)
  if (card.used_cents < 0) return `${invoiceTotalText(card.used_cents)} · ${availableText(card)}`
  return `${formatCents(card.used_cents)} de ${formatCents(card.limit_cents)} · ${availableText(card)}`
}
