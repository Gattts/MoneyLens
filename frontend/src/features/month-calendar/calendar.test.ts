import { describe, expect, it } from 'vitest'

import { occurrence } from '@/features/dashboard/test-data'
import { card, entry, invoice } from '@/features/today/test-data'

import { type Bill, dayBills, dayLabel, daySpending, monthGrid, moveWithinMonth, spendLevel } from './calendar'

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string) => text.replace(/\u00a0/g, ' ')

const NUBANK = card({ id: 1, name: 'Nubank' })
const INTER = card({ id: 3, name: 'Inter' })

const expense = (date: string, amount_cents: number) => entry({ date, amount_cents })
const savings = (date: string, amount_cents: number) => entry({ date, amount_cents, bucket: 'savings' })
const fixaBill = (overdue: boolean, rule_id = 1, kind: 'expense' | 'income' = 'expense'): Bill => ({
  kind: 'fixa',
  key: `fixa:${rule_id}:2026-12-14`,
  occurrence: occurrence({ rule_id, date: '2026-12-14', kind }),
  overdue,
})

describe('monthGrid', () => {
  it('fevereiro de 2026 começa no domingo e tem 4 semanas; agosto de 2026 tem 6', () => {
    const february = monthGrid('2026-02')
    expect(february).toHaveLength(4)
    expect(february[0][0]).toBe('2026-02-01')
    expect(february[3][6]).toBe('2026-02-28')
    const august = monthGrid('2026-08')
    expect(august).toHaveLength(6)
    expect(august[0].slice(5)).toEqual([null, '2026-08-01'])
    expect(august[5][1]).toBe('2026-08-31')
    expect(august[5].slice(2)).toEqual([null, null, null, null, null])
    expect(august.every((week) => week.length === 7)).toBe(true)
  })

  it('dezembro de 2026 começa na terça', () => {
    expect(monthGrid('2026-12')[0]).toEqual([
      null,
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])
  })
})

describe('o gasto do dia', () => {
  it('a compra e o estorno no mesmo dia deixam o dia sem gasto', () => {
    const spent = daySpending([
      expense('2026-12-14', 5_000),
      expense('2026-12-14', -5_000),
      savings('2026-12-14', 9_000),
    ])
    expect(spent.get('2026-12-14') ?? 0).toBe(0)
    expect(spendLevel(0, 10_000)).toBe(0)
  })

  it('soma só as saídas de cada dia; entrada e aporte não contam', () => {
    const spent = daySpending([
      expense('2026-12-14', 2_000),
      expense('2026-12-14', 3_000),
      entry({ date: '2026-12-14', kind: 'income', bucket: null, amount_cents: 100_000 }),
      expense('2026-12-15', 700),
    ])
    expect(spent.get('2026-12-14')).toBe(5_000)
    expect(spent.get('2026-12-15')).toBe(700)
  })

  it('o estorno maior que a compra não deixa o dia negativo', () => {
    expect(daySpending([expense('2026-12-14', 1_000), expense('2026-12-14', -3_000)]).get('2026-12-14') ?? 0).toBe(0)
  })

  it('os níveis vão de 1 a 3, pelo dia de maior gasto', () => {
    expect([1, 3_333, 3_334, 6_667, 10_000].map((cents) => spendLevel(cents, 10_000))).toEqual([1, 1, 2, 3, 3])
    expect(spendLevel(500, 0)).toBe(0)
  })
})

describe('as contas do dia', () => {
  it('a fatura vai para a data impressa, a paga some, e a passada é vencida', () => {
    const bills = dayBills(
      '2026-12',
      [],
      [
        {
          card: NUBANK,
          invoice: invoice({
            card_id: 1,
            shown_due_date: '2026-12-10',
            due_date: '2026-12-11',
            status: 'overdue',
            remaining_cents: 5_000,
          }),
        },
        {
          card: INTER,
          invoice: invoice({ card_id: 3, shown_due_date: '2026-12-20', status: 'paid', remaining_cents: 0 }),
        },
      ],
      '2026-12-15',
    )
    expect(bills.get('2026-12-10')).toMatchObject([{ kind: 'invoice', overdue: true, key: 'fatura:1:2026-11' }])
    expect(bills.has('2026-12-11')).toBe(false)
    expect(bills.has('2026-12-20')).toBe(false)
  })

  it('a fatura impressa em outro mês vai para o dia do banco; fora do mês nos dois, fica de fora', () => {
    const shownBefore = invoice({ card_id: 1, shown_due_date: '2026-11-30', due_date: '2026-12-01' })
    const outside = invoice({ card_id: 3, shown_due_date: '2027-01-02', due_date: '2027-01-03' })
    const bills = dayBills(
      '2026-12',
      [],
      [
        { card: NUBANK, invoice: shownBefore },
        { card: INTER, invoice: outside },
      ],
      '2026-11-30',
    )
    expect([...bills.keys()]).toEqual(['2026-12-01'])
    expect(bills.get('2026-12-01')).toMatchObject([{ kind: 'invoice', overdue: false }])
  })

  it('fatura sem nada a pagar, ou paga antes do app, não aparece', () => {
    const bills = dayBills(
      '2026-12',
      [],
      [
        { card: NUBANK, invoice: invoice({ shown_due_date: '2026-12-07', remaining_cents: 0, status: 'closed' }) },
        { card: INTER, invoice: invoice({ shown_due_date: '2026-12-08', status: 'paid_before_tracking' }) },
      ],
      '2026-11-30',
    )
    expect(bills.size).toBe(0)
  })

  it('a fixa de entrada e a de saída entram no dia delas; a atrasada é vencida', () => {
    const bills = dayBills(
      '2026-12',
      [
        occurrence({ rule_id: 1, kind: 'income', description: 'Salário', date: '2026-12-20' }),
        occurrence({ rule_id: 2, description: 'Academia', date: '2026-12-20' }),
        occurrence({ rule_id: 3, description: 'Internet', date: '2026-12-02' }),
        occurrence({ rule_id: 4, description: 'Fora', date: '2026-11-28' }),
      ],
      [],
      '2026-12-15',
    )
    expect(bills.get('2026-12-20')?.map((bill) => bill.key)).toEqual(['fixa:2:2026-12-20', 'fixa:1:2026-12-20'])
    expect(bills.get('2026-12-02')).toMatchObject([{ kind: 'fixa', overdue: true }])
    expect(bills.has('2026-11-28')).toBe(false)
  })

  it('no mesmo dia, as faturas vêm antes das fixas', () => {
    const bills = dayBills(
      '2026-12',
      [occurrence({ rule_id: 2, description: 'Academia', date: '2026-12-07' })],
      [{ card: NUBANK, invoice: invoice({ card_id: 1, shown_due_date: '2026-12-07' }) }],
      '2026-11-30',
    )
    expect(bills.get('2026-12-07')?.map((bill) => bill.kind)).toEqual(['invoice', 'fixa'])
  })
})

describe('dayLabel', () => {
  it('o nome do dia diz o gasto, hoje e as contas; com o olho fechado, sem o valor', () => {
    const base = { today: '2026-12-30', hidden: false }
    expect(plain(dayLabel({ ...base, day: '2026-12-14', spentCents: 12_000, bills: [] }))).toBe(
      '14 de dezembro: R$ 120,00 em gastos',
    )
    expect(plain(dayLabel({ ...base, day: '2026-12-30', spentCents: 12_000, bills: [fixaBill(false)] }))).toBe(
      '30 de dezembro, hoje: R$ 120,00 em gastos, 1 conta a vencer',
    )
    expect(dayLabel({ ...base, day: '2026-12-14', spentCents: 0, bills: [fixaBill(true), fixaBill(true, 2)] })).toBe(
      '14 de dezembro: 2 contas vencidas',
    )
    expect(dayLabel({ ...base, day: '2026-12-31', spentCents: 0, bills: [fixaBill(false), fixaBill(false, 2)] })).toBe(
      '31 de dezembro: 2 contas a vencer',
    )
    expect(dayLabel({ ...base, day: '2026-12-14', spentCents: 0, bills: [fixaBill(true), fixaBill(false, 2)] })).toBe(
      '14 de dezembro: 1 conta a vencer, 1 conta vencida',
    )
    expect(dayLabel({ ...base, day: '2026-12-14', spentCents: 12_000, bills: [], hidden: true })).toBe(
      '14 de dezembro: com gastos',
    )
    expect(dayLabel({ ...base, day: '2026-12-14', spentCents: 0, bills: [] })).toBe('14 de dezembro')
    expect(dayLabel({ ...base, day: '2026-12-30', spentCents: 0, bills: [] })).toBe('30 de dezembro, hoje')
    expect(dayLabel({ ...base, day: '2026-12-01', spentCents: 0, bills: [] })).toBe('1 de dezembro')
  })

  it('a fixa de entrada (o salário) não conta como conta: é "entrada a receber", ou "atrasada" depois do dia', () => {
    const base = { today: '2026-12-10', hidden: false, day: '2026-12-14', spentCents: 0 }
    expect(dayLabel({ ...base, bills: [fixaBill(false), fixaBill(false, 2, 'income')] })).toBe(
      '14 de dezembro: 1 conta a vencer, 1 entrada a receber',
    )
    expect(dayLabel({ ...base, bills: [fixaBill(false, 2, 'income'), fixaBill(false, 3, 'income')] })).toBe(
      '14 de dezembro: 2 entradas a receber',
    )
    expect(dayLabel({ ...base, bills: [fixaBill(true), fixaBill(true, 2, 'income')] })).toBe(
      '14 de dezembro: 1 conta vencida, 1 entrada atrasada',
    )
    expect(dayLabel({ ...base, bills: [fixaBill(true, 2, 'income'), fixaBill(true, 3, 'income')] })).toBe(
      '14 de dezembro: 2 entradas atrasadas',
    )
  })

  it('com as quatro contagens no mesmo dia, as contas vêm antes das entradas, e a do dia antes da atrasada', () => {
    const base = { today: '2026-12-10', hidden: false, day: '2026-12-14', spentCents: 0 }
    const bills = [fixaBill(true, 4, 'income'), fixaBill(false, 3, 'income'), fixaBill(true, 2), fixaBill(false, 1)]
    expect(dayLabel({ ...base, bills })).toBe(
      '14 de dezembro: 1 conta a vencer, 1 conta vencida, 1 entrada a receber, 1 entrada atrasada',
    )
  })

  it('o dia escolhido diz ", escolhido", depois do "hoje" e antes do gasto', () => {
    const base = { today: '2026-12-30', hidden: false, chosen: true }
    expect(dayLabel({ ...base, day: '2026-12-14', spentCents: 0, bills: [] })).toBe('14 de dezembro, escolhido')
    expect(dayLabel({ ...base, day: '2026-12-30', spentCents: 0, bills: [] })).toBe('30 de dezembro, hoje, escolhido')
    expect(plain(dayLabel({ ...base, day: '2026-12-14', spentCents: 12_000, bills: [fixaBill(true)] }))).toBe(
      '14 de dezembro, escolhido: R$ 120,00 em gastos, 1 conta vencida',
    )
  })
})

describe('moveWithinMonth', () => {
  it('anda dias e semanas sem sair do mês: preso no primeiro e no último dia', () => {
    expect(moveWithinMonth('2026-12-30', -7)).toBe('2026-12-23')
    expect(moveWithinMonth('2026-12-30', 7)).toBe('2026-12-31')
    expect(moveWithinMonth('2026-12-31', 1)).toBe('2026-12-31')
    expect(moveWithinMonth('2026-12-03', -7)).toBe('2026-12-01')
    expect(moveWithinMonth('2026-02-27', 7)).toBe('2026-02-28')
  })
})
