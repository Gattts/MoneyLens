import { describe, expect, it } from 'vitest'

import type { Notice } from '@/lib/types'

import { HIGHLIGHTED_KINDS, noticeMessage } from './notice-labels'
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
      'Streaming subiu: R$ 39,90 em out. → R$ 44,90 em nov. (R$ 5,00 a mais)',
    )
  })

  it('cobrança nova que se repete', () => {
    const data = { description: 'Spotify', amount_cents: 2_190, months: ['2026-09', '2026-10', '2026-11'] }
    expect(plain(noticeMessage(notice({ kind: 'new_recurring', data })))).toBe(
      'Spotify aparece todo mês: R$ 21,90 em set., out. e nov. Virar fixa?',
    )
  })

  it('cobrança nova até maio: o ponto da frase não some', () => {
    const data = { description: 'Spotify', amount_cents: 2_190, months: ['2027-03', '2027-04', '2027-05'] }
    expect(plain(noticeMessage(notice({ kind: 'new_recurring', data })))).toBe(
      'Spotify aparece todo mês: R$ 21,90 em mar., abr. e maio. Virar fixa?',
    )
  })
})

describe('avisos de sobra', () => {
  const TODAY = '2026-11-30'
  // Os dados inteiros do aviso, sem os do lembrete de fatura que `notice()` põe por padrão.
  const leftover = (kind: 'leftover_short' | 'leftover_low', data: Notice['data']): Notice => ({
    ...notice({ kind }),
    data,
  })
  const short = (negative_on: string, data: Notice['data']) =>
    leftover('leftover_short', { horizon: '2026-12-24', negative_on, ...data })
  const invoiceItem = { item_kind: 'invoice', card_id: 2, card_name: 'PicPay', invoice_month: '2026-11' } as const
  const message = (item: Notice) => plain(noticeMessage(item, TODAY))

  it('faltar depois de uma fixa ou de um lançamento', () => {
    const rent = { balance_cents: -15_000, item_kind: 'recurring', description: 'Aluguel' } as const
    expect(message(short('2026-12-10', rent))).toBe(
      'Vai faltar dinheiro em 10/12: depois de Aluguel, o saldo fica R$ 150,00 no vermelho',
    )
    const gift = { balance_cents: -1_000, item_kind: 'transaction', description: 'Presente' } as const
    expect(message(short('2026-12-03', gift))).toBe(
      'Vai faltar dinheiro em 03/12: depois de Presente, o saldo fica R$ 10,00 no vermelho',
    )
  })

  it('faltar depois da fatura, da sua parte da fatura e no próprio dia', () => {
    const own = { ...invoiceItem, balance_cents: -5_000, paid_by_other: false, overdue: false }
    expect(message(short('2026-12-07', { ...own, due_date: '2026-12-07' }))).toBe(
      'Vai faltar dinheiro em 07/12: depois da fatura do PicPay, o saldo fica R$ 50,00 no vermelho',
    )
    expect(message(short('2026-12-07', { ...own, paid_by_other: true, due_date: '2026-12-07' }))).toBe(
      'Vai faltar dinheiro em 07/12: depois da sua parte da fatura do PicPay, o saldo fica R$ 50,00 no vermelho',
    )
    expect(message(short(TODAY, { ...own, due_date: TODAY }))).toBe(
      'Vai faltar dinheiro hoje: depois da fatura do PicPay, o saldo fica R$ 50,00 no vermelho',
    )
  })

  it('faltar por uma fatura vencida sem pagamento registrado', () => {
    const overdue = { ...invoiceItem, card_name: 'Inter', balance_cents: -20_000, paid_by_other: false }
    expect(message(short(TODAY, { ...overdue, overdue: true, due_date: '2026-11-12' }))).toBe(
      'Vai faltar dinheiro hoje: a fatura do Inter que venceu em 12/11 está sem pagamento registrado, e o saldo fica R$ 200,00 no vermelho',
    )
  })

  it('faltar depois de um pagamento de fatura com data futura', () => {
    const payment = { balance_cents: -5_000, item_kind: 'payment', card_name: 'PicPay' } as const
    expect(message(short('2026-12-12', payment))).toBe(
      'Vai faltar dinheiro em 12/12: depois do pagamento da fatura do PicPay, o saldo fica R$ 50,00 no vermelho',
    )
  })

  it('faltar porque o saldo de hoje já é negativo', () => {
    expect(message(short(TODAY, { balance_cents: -2_000, item_kind: 'balance' }))).toBe(
      'Vai faltar dinheiro hoje: o saldo já está R$ 20,00 no vermelho',
    )
  })

  it('sobrar pouco até a véspera do salário', () => {
    expect(message(leftover('leftover_low', { horizon: '2026-12-24', amount_cents: 5_000 }))).toBe(
      'Vai sobrar pouco até 24/12: R$ 50,00',
    )
  })

  it('só o "faltar" entra no destaque do Início e no aviso rápido', () => {
    expect(HIGHLIGHTED_KINDS).toContain('leftover_short')
    expect(HIGHLIGHTED_KINDS).not.toContain('leftover_low')
  })
})
