import type { Card } from '@/lib/types'

/** A soma das faturas atuais (a de cada cartão, como a página mostra); a frase do título de Cartões. */
export function cardsInvoiceTotal(cards: Pick<Card, 'current_invoice'>[]): number {
  return cards.reduce((sum, card) => sum + card.current_invoice.total_cents, 0)
}
