import { describe, expect, it } from 'vitest'

import {
  cycleTitle,
  fixasInside,
  fixasInsideText,
  footerText,
  itemDetail,
  itemLine,
  itemName,
  leftoverStat,
  negativeText,
  outflowText,
  staleText,
} from './leftover-labels'
import { INTER, leftover, leftoverItem, PICPAY, RENT, withoutBalance } from './test-data'

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

const OVERDUE = { ...PICPAY, date: '2026-11-30', due_date: '2026-11-12', status: 'overdue' } as const

describe('textos do quanto vai sobrar', () => {
  it('o título segue o salário', () => {
    expect(cycleTitle(leftover())).toBe('Até o próximo salário')
    expect(cycleTitle(leftover({ salary: null }))).toBe('Até o fim do mês')
  })

  it('o nome de cada item', () => {
    expect(itemName(PICPAY)).toBe('Fatura do PicPay')
    expect(itemName({ ...PICPAY, paid_by_other: true })).toBe('Sua parte da fatura do PicPay')
    expect(itemName(leftoverItem({ kind: 'payment', name: 'PicPay' }))).toBe('Pagamento da fatura do PicPay')
    expect(itemName(RENT)).toBe('Aluguel')
  })

  it('o detalhe da fatura vencida, da paga em parte e da aberta', () => {
    expect(itemDetail(OVERDUE)).toBe('venceu em 12/11, sem pagamento registrado')
    expect(itemDetail({ ...OVERDUE, status: 'partially_paid' })).toBe('venceu em 12/11, paga em parte')
    expect(itemDetail(INTER)).toBe('fecha 05/12 · já antecipado')
    expect(itemDetail({ ...INTER, prepaid_cents: 0 })).toBe('fecha 05/12')
    expect(itemDetail(PICPAY)).toBeNull()
    expect(itemDetail(RENT)).toBeNull()
  })

  it('a fixa atrasada diz o dia da agenda; a do dia, nada', () => {
    const late = leftoverItem({ date: '2026-11-30', name: 'Salário', rule_id: 3, scheduled_date: '2026-11-25' })
    expect(itemDetail(late)).toBe('era para 25/11, ainda não confirmada')
    expect(itemDetail({ ...late, scheduled_date: '2026-11-30' })).toBeNull()
  })

  it('fatura cobrada que a tela de Cartões chama de paga não aparece como sem pagamento', () => {
    expect(itemDetail({ ...OVERDUE, status: 'paid' })).toBeNull()
  })

  it('a linha com e sem o saldo depois dela', () => {
    expect(plain(itemLine(PICPAY))).toBe('07/12 · Fatura do PicPay · -R$ 300,00 · fica R$ 300,00')
    expect(plain(itemLine(RENT))).toBe('10/12 · Aluguel · -R$ 450,00 · fica -R$ 150,00')
    expect(plain(itemLine({ ...PICPAY, balance_after_cents: null }))).toBe('07/12 · Fatura do PicPay · -R$ 300,00')
  })

  it('o rodapé e o dia negativo', () => {
    expect(plain(footerText(leftover()))).toBe('Vai faltar R$ 150,00 até 24/12')
    expect(plain(footerText(leftover({ end_cents: 5_000, first_negative: null })))).toBe(
      'Vai sobrar R$ 50,00 até 24/12',
    )
    expect(negativeText(leftover())).toBe('Fica negativo em 10/12')
    expect(negativeText(leftover({ today_cents: -2_000, end_cents: -2_000 }))).toBe('Já está negativo')
    expect(negativeText(leftover({ end_cents: 5_000, first_negative: null }))).toBeNull()
  })

  it('sem saldo, a soma das saídas', () => {
    expect(plain(outflowText(withoutBalance()))).toBe('Até 24/12 ainda saem R$ 750,00 em faturas, fixas e lançamentos.')
  })

  it('o saldo antigo usa a data do último salário, nunca a do próximo', () => {
    const salary = { description: 'Salário', amount_cents: 200_000, next_date: '2027-01-25', last_date: '2026-12-25' }
    const balance = { amount_cents: 60_000, as_of: '2026-11-30', stale: true }
    expect(staleText(leftover({ salary, balance }))).toBe(
      'Seu saldo é de 30/11, antes do salário de 25/12. Atualize para a conta ficar certa.',
    )
    const old = { amount_cents: 60_000, as_of: '2026-08-10', stale: true }
    expect(staleText(leftover({ salary: null, balance: old }))).toBe(
      'Seu saldo é de 10/08. Atualize para a conta ficar certa.',
    )
    expect(staleText(leftover())).toBeNull()
  })

  it('o salário confirmado depois do saldo, com data de antes dele, não vira "antes do salário"', () => {
    const salary = { description: 'Salário', amount_cents: 200_000, next_date: '2026-12-25', last_date: '2026-11-25' }
    const balance = { amount_cents: 60_000, as_of: '2026-11-27', stale: true }
    expect(staleText(leftover({ salary, balance }))).toBe(
      'O salário de 25/11 foi confirmado depois do seu saldo de 27/11. Se ele entrou depois que você informou o ' +
        'saldo, atualize para a conta ficar certa.',
    )
  })

  it('as fixas que contam como já dentro do saldo novo', () => {
    const pending_until_today = [
      { rule_id: 1, description: 'Internet', date: '2026-10-28', amount_cents: -10_000 },
      { rule_id: 2, description: 'Salário', date: '2026-11-25', amount_cents: 200_000 },
      { rule_id: 3, description: 'Aluguel', date: '2026-11-28', amount_cents: -45_000 },
    ]
    const balance = { amount_cents: 1_000, as_of: '2026-11-01', stale: false }
    const fixas = fixasInside(leftover({ balance, pending_until_today }), '2026-11-27')
    expect(fixas.map((fixa) => fixa.description)).toEqual(['Salário'])
    const both = fixasInside(leftover({ balance, pending_until_today }), '2026-11-30')
    expect(plain(fixasInsideText(both))).toBe(
      'Contam como já dentro deste saldo: Salário 25/11 +R$ 2.000,00 · Aluguel 28/11 -R$ 450,00.',
    )
    expect(fixasInside(leftover({ balance: null, pending_until_today }), '2026-11-30')).toHaveLength(3)
  })
})

describe('o 4º número do Painel', () => {
  it('com o fim negativo: Vai faltar, sem sinal e em vermelho, com o resultado do mês na dica', () => {
    const stat = leftoverStat(leftover(), 123_400, 50_000)
    expect({ ...stat, hint: plain(stat.hint) }).toEqual({
      title: 'Vai faltar até 24/12',
      cents: 15_000,
      tone: 'danger',
      hint: 'Resultado do mês: R$ 1.234,00',
      hintDanger: false,
    })
  })

  it('com o fim positivo: Vai sobrar', () => {
    const stat = leftoverStat(leftover({ end_cents: 5_000, first_negative: null }), 123_400, 50_000)
    expect([stat.title, stat.cents, stat.tone, plain(stat.hint), stat.hintDanger]).toEqual([
      'Vai sobrar até 24/12',
      5_000,
      'neutral',
      'Resultado do mês: R$ 1.234,00',
      false,
    ])
  })

  it('negativo no meio do caminho e saldo de hoje negativo', () => {
    const dip = leftoverStat(leftover({ end_cents: 5_000 }), 0, 0)
    expect([dip.hint, dip.hintDanger]).toEqual(['Fica negativo em 10/12', true])
    const today = leftoverStat(leftover({ today_cents: -2_000, end_cents: -2_000 }), 0, 0)
    expect([today.title, today.hint, today.hintDanger]).toEqual(['Vai faltar até 24/12', 'Já está negativo', true])
  })

  it('sem projeção ou sem saldo: Resultado do mês, como antes', () => {
    for (const value of [undefined, withoutBalance()]) {
      const stat = leftoverStat(value, -1_000, 2_500)
      expect([stat.title, stat.cents, stat.tone, plain(stat.hint), stat.hintDanger]).toEqual([
        'Resultado do mês',
        -1_000,
        'neutral',
        'Realizado até agora: R$ 25,00',
        false,
      ])
    }
  })
})
