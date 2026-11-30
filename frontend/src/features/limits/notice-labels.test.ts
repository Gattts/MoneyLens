import { describe, expect, it } from 'vitest'

import { noticeMessage } from './notice-labels'
import { notice } from './test-data'

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string) => text.replace(/\u00a0/g, ' ')

const invoice = (kind: 'invoice_due_soon' | 'invoice_due_today' | 'invoice_overdue', due_date = '2026-11-17') =>
  notice({ kind, data: { due_date } })
const rent = (kind: 'recurring_due_soon' | 'recurring_due_today' | 'recurring_overdue') =>
  notice({
    kind,
    data: { rule_id: 3, description: 'Aluguel', month: '2026-11', due_date: '2026-11-10', amount_cents: 180_000 },
  })

describe('noticeMessage', () => {
  it('lembretes de fatura', () => {
    expect(plain(noticeMessage(invoice('invoice_due_soon'), '2026-11-15'))).toBe(
      'Fatura do Nubank vence em 2 dias: R$ 78,80',
    )
    expect(plain(noticeMessage(invoice('invoice_due_soon'), '2026-11-16'))).toBe(
      'Fatura do Nubank vence amanhã: R$ 78,80',
    )
    expect(plain(noticeMessage(invoice('invoice_due_today')))).toBe('Fatura do Nubank vence hoje: R$ 78,80')
    expect(plain(noticeMessage(invoice('invoice_overdue', '2026-11-05')))).toBe(
      'Fatura do Nubank venceu em 05/11 sem pagamento: faltam R$ 78,80',
    )
  })

  it('o lembrete de 1 a 2 dias nunca mostra 0 ou dias negativos', () => {
    expect(plain(noticeMessage(invoice('invoice_due_soon'), '2026-11-17'))).toBe(
      'Fatura do Nubank vence amanhã: R$ 78,80',
    )
    expect(plain(noticeMessage(invoice('invoice_due_soon'), '2026-11-18'))).toBe(
      'Fatura do Nubank vence amanhã: R$ 78,80',
    )
    expect(plain(noticeMessage(invoice('invoice_due_soon'), '2026-11-10'))).toBe(
      'Fatura do Nubank vence em 2 dias: R$ 78,80',
    )
  })

  it('lembrete resolvido mostra a data do vencimento, não "amanhã" nem "hoje"', () => {
    const closed = { closed_at: '2026-11-16T12:00:00Z' }
    expect(plain(noticeMessage({ ...invoice('invoice_due_soon'), ...closed }, '2026-11-20'))).toBe(
      'Fatura do Nubank vence em 17/11: R$ 78,80',
    )
    expect(plain(noticeMessage({ ...invoice('invoice_due_today'), ...closed }, '2026-11-20'))).toBe(
      'Fatura do Nubank vence em 17/11: R$ 78,80',
    )
    expect(plain(noticeMessage({ ...rent('recurring_due_soon'), ...closed }))).toBe(
      'Aluguel vence em 10/11: R$ 1.800,00',
    )
    expect(noticeMessage({ ...rent('recurring_due_today'), ...closed })).toBe('Aluguel vence em 10/11')
  })

  it('lembretes de fixa', () => {
    expect(plain(noticeMessage(rent('recurring_due_soon'), '2026-11-08'))).toBe('Aluguel vence em 2 dias: R$ 1.800,00')
    expect(plain(noticeMessage(rent('recurring_due_soon'), '2026-11-09'))).toBe('Aluguel vence amanhã: R$ 1.800,00')
    expect(noticeMessage(rent('recurring_due_today'))).toBe('Aluguel vence hoje')
    expect(noticeMessage(rent('recurring_overdue'))).toBe('Aluguel (10/11) ainda não foi confirmado')
  })

  it('cobrança duplicada, com e sem cartão', () => {
    const data = { description: 'UBER *TRIP', amount_cents: 2_390, dates: ['2026-11-10', '2026-11-10'] }
    expect(plain(noticeMessage(notice({ kind: 'duplicate_charge', data: { ...data, card_name: 'Nubank' } })))).toBe(
      'Possível cobrança duplicada: UBER *TRIP R$ 23,90 duas vezes em 10/11 (Nubank)',
    )
    expect(plain(noticeMessage(notice({ kind: 'duplicate_charge', data: { ...data, card_name: null } })))).toBe(
      'Possível cobrança duplicada: UBER *TRIP R$ 23,90 duas vezes em 10/11',
    )
  })

  it('assinatura que subiu', () => {
    const data = {
      description: 'Streaming',
      previous_cents: 3_990,
      amount_cents: 4_490,
      previous_month: '2026-10',
      month: '2026-11',
    }
    expect(plain(noticeMessage(notice({ kind: 'price_increase', data })))).toBe(
      'Streaming subiu: R$ 39,90 em out → R$ 44,90 em nov (+R$ 5,00)',
    )
  })

  it('cobrança nova que se repete', () => {
    const data = { description: 'Spotify', amount_cents: 2_190, months: ['2026-09', '2026-10', '2026-11'] }
    expect(plain(noticeMessage(notice({ kind: 'new_recurring', data })))).toBe(
      'Spotify aparece todo mês: R$ 21,90 em set, out e nov. Virar fixa?',
    )
  })
})
