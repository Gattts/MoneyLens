import { describe, expect, it } from 'vitest'

import type { Card } from '@/lib/types'

import { cardsInvoiceTotal } from './cards-summary'

const withInvoice = (total_cents: number) => ({ current_invoice: { total_cents } }) as Pick<Card, 'current_invoice'>

describe('cardsInvoiceTotal', () => {
  it('sem cartões, zero', () => {
    expect(cardsInvoiceTotal([])).toBe(0)
  })

  it('soma a fatura atual de cada cartão', () => {
    expect(cardsInvoiceTotal([withInvoice(12_345), withInvoice(30_000)])).toBe(42_345)
  })

  it('uma fatura com crédito maior que as compras (negativa) desconta da soma', () => {
    expect(cardsInvoiceTotal([withInvoice(10_000), withInvoice(-2_500)])).toBe(7_500)
  })
})
