import { describe, expect, it } from 'vitest'

import type { Category, TransactionDraft } from '@/lib/types'

import {
  canSave,
  dateLabel,
  INSTALLMENT_PROBLEM,
  installmentProblem,
  installmentsLabel,
  missingLine,
  missingPieces,
  spokenReading,
  toCreatePayload,
  toFormValues,
  withKind,
  withPayment,
} from './draft'

const base: TransactionDraft = {
  description: 'Almoço',
  kind: 'expense',
  amount_cents: 3200,
  installments: 1,
  date: '2026-12-29',
  payment_method: 'credit_card',
  card_id: 1,
  category_id: 10,
}
const draft = (changes: Partial<TransactionDraft> = {}): TransactionDraft => ({ ...base, ...changes })
/** O Intl separa "R$" do número com um espaço que não quebra; aqui, um espaço comum. */
const plain = (text: string | null) => text?.replace(/\s/g, ' ') ?? null

function category(overrides: Partial<Category>): Category {
  return {
    id: 1,
    name: 'Comida fora',
    icon: '🍽️',
    description: '',
    kind: 'expense',
    default_bucket: 'wants',
    archived: false,
    ...overrides,
  }
}

describe('o que falta', () => {
  it.each([
    [{}, []],
    [{ amount_cents: null }, ['amount']],
    [{ description: null }, ['description']],
    [{ description: '  ' }, ['description']],
    [{ category_id: null }, ['category']],
    [{ card_id: null }, ['card']],
    [{ payment_method: 'pix', card_id: null }, []],
    [{ amount_cents: null, category_id: null }, ['amount', 'category']],
  ] as const)('com %j falta %j', (changes, pieces) => {
    expect(missingPieces(draft(changes))).toEqual(pieces)
    expect(canSave(draft(changes))).toBe(pieces.length === 0)
  })

  it('a linha do que falta', () => {
    expect(missingLine([])).toBeNull()
    expect(missingLine(['amount'])).toBe('Para salvar, falta o valor.')
    expect(missingLine(['amount', 'category'])).toBe('Para salvar, falta o valor e a categoria.')
    expect(missingLine(['amount', 'description', 'category', 'card'])).toBe(
      'Para salvar, falta o valor, a descrição, a categoria e o cartão.',
    )
  })

  it('parcelas no débito, no dinheiro e na transferência têm a mensagem do servidor e não salvam', () => {
    for (const method of ['debit', 'cash', 'transfer'] as const) {
      const changed = draft({ installments: 3, payment_method: method, card_id: null })
      expect(installmentProblem(changed)).toBe(INSTALLMENT_PROBLEM)
      expect(canSave(changed)).toBe(false)
    }
    expect(installmentProblem(draft({ installments: 3, payment_method: 'pix', card_id: null }))).toBeNull()
    expect(installmentProblem(draft({ installments: 1, payment_method: 'debit', card_id: null }))).toBeNull()
  })

  it('uma descrição acima de 120 letras não salva', () => {
    expect(canSave(draft({ description: 'a'.repeat(120) }))).toBe(true)
    expect(canSave(draft({ description: 'a'.repeat(121) }))).toBe(false)
  })
})

describe('as trocas', () => {
  it('virar receita tira a categoria, o crédito e as parcelas; o mesmo tipo não muda nada', () => {
    expect(withKind(draft({ installments: 3 }), 'income')).toEqual({
      ...base,
      kind: 'income',
      category_id: null,
      payment_method: 'pix',
      card_id: null,
      installments: 1,
    })
    expect(withKind(draft({ payment_method: 'debit', card_id: null }), 'income').payment_method).toBe('debit')
    const same = draft()
    expect(withKind(same, 'expense')).toBe(same)
  })

  it('virar despesa tira a categoria e mantém a forma de pagamento', () => {
    expect(withKind(draft({ kind: 'income', payment_method: 'pix', card_id: null }), 'expense')).toEqual({
      ...base,
      kind: 'expense',
      category_id: null,
      payment_method: 'pix',
      card_id: null,
    })
  })

  it('o cartão só fica no crédito', () => {
    expect(withPayment(draft(), 'pix', 1)).toMatchObject({ payment_method: 'pix', card_id: null })
    expect(withPayment(draft({ payment_method: 'pix', card_id: null }), 'credit_card', 2)).toMatchObject({
      payment_method: 'credit_card',
      card_id: 2,
    })
  })
})

describe('o que vai para o servidor e para a janela', () => {
  it('o pedido deixa a faixa do orçamento para o servidor', () => {
    expect(toCreatePayload(draft({ installments: 3 }))).toEqual({
      description: 'Almoço',
      kind: 'expense',
      amount_cents: 3200,
      date: '2026-12-29',
      category_id: 10,
      bucket: null,
      payment_method: 'credit_card',
      card_id: 1,
      goal_id: null,
      notes: '',
      installments: 3,
    })
  })

  it('a janela recebe o rascunho com a faixa da categoria', () => {
    const categories = [category({ id: 10, default_bucket: 'wants' })]
    expect(toFormValues(draft(), categories)).toEqual({
      kind: 'expense',
      description: 'Almoço',
      amount: '32,00',
      date: '2026-12-29',
      category_id: '10',
      bucket: 'wants',
      payment_method: 'credit_card',
      card_id: '1',
      installments: '1',
      goal_id: '',
      notes: '',
    })
    expect(
      toFormValues(draft({ amount_cents: null, description: null, category_id: null, card_id: null }), categories),
    ).toMatchObject({ amount: '', description: '', category_id: '', bucket: '', card_id: '' })
  })

  it('na receita, a janela fica sem faixa', () => {
    const salary = category({ id: 20, kind: 'income', default_bucket: null })
    const income = draft({ kind: 'income', category_id: 20, payment_method: 'pix', card_id: null })
    expect(toFormValues(income, [salary])).toMatchObject({ kind: 'income', category_id: '20', bucket: '' })
  })
})

describe('os textos', () => {
  it.each([
    ['2026-12-29', '2026-12-29', 'Hoje'],
    ['2026-12-28', '2026-12-29', 'Ontem'],
    ['2026-12-25', '2026-12-29', '25/12'],
    ['2026-12-30', '2026-12-29', '30/12'],
    ['2025-12-30', '2026-12-29', '30/12/2025'],
    ['2027-01-01', '2026-12-31', '01/01/2027'],
    // A mais de 6 meses de hoje, o ano aparece mesmo no ano de hoje: "10/01" dito em 30/12 vai para onze meses atrás.
    ['2026-01-05', '2026-12-30', '05/01/2026'],
    ['2026-06-29', '2026-12-30', '29/06/2026'],
    ['2026-07-05', '2026-12-30', '05/07'],
    ['2026-07-01', '2026-12-30', '01/07'],
    // A borda dos 183 dias, e o futuro distante também mostra o ano.
    ['2026-06-30', '2026-12-30', '30/06'],
    ['2026-12-20', '2026-01-05', '20/12/2026'],
  ])('o dia %s visto em %s é %s', (date, today, label) => expect(dateLabel(date, today)).toBe(label))

  it('parcelas', () => {
    expect(installmentsLabel(draft())).toBeNull()
    expect(plain(installmentsLabel(draft({ installments: 3, amount_cents: 30000 })))).toBe('3× de R$ 100,00')
    expect(installmentsLabel(draft({ installments: 3, amount_cents: null }))).toBe('3 parcelas')
  })

  it('o que o leitor de tela ouve', () => {
    const names = { category: 'Comida fora', payment: 'Nubank' }
    expect(plain(spokenReading(draft(), names, '2026-12-29'))).toBe(
      'Entendi assim: Almoço, R$ 32,00, despesa, Comida fora, Nubank, hoje',
    )
    expect(
      plain(
        spokenReading(draft({ amount_cents: null, category_id: null }), { ...names, category: null }, '2026-12-29'),
      ),
    ).toBe('Entendi assim: Almoço, despesa, Nubank, hoje. Para salvar, falta o valor e a categoria.')
    expect(plain(spokenReading(draft({ installments: 3, amount_cents: 30000 }), names, '2026-12-29'))).toBe(
      'Entendi assim: Almoço, R$ 300,00, despesa, Comida fora, Nubank, hoje, em 3 parcelas',
    )
  })
})
