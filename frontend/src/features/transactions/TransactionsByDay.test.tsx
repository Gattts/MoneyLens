import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setValuesHidden } from '@/lib/hidden-values'
import type { Card, Category, Transaction } from '@/lib/types'

import { TransactionsByDay } from './TransactionsByDay'

const CATEGORY = {
  id: 1,
  name: 'Mercado',
  icon: '🛒',
  kind: 'expense',
  default_bucket: 'needs',
  archived: false,
} as Category
const CARD = { id: 7, name: 'Nubank', closing_day: 29, due_day: 5 } as Card
const TODAY = '2026-12-31'

function row(overrides: Partial<Transaction>): Transaction {
  return {
    id: 1,
    description: 'Mercado do bairro',
    kind: 'expense',
    amount_cents: 10_000,
    date: '2026-11-10',
    category_id: 1,
    bucket: 'needs',
    payment_method: 'pix',
    card_id: null,
    goal_id: null,
    notes: '',
    installment_group: null,
    installment_number: null,
    installment_total: null,
    recurring_rule_id: null,
    recurrence_month: null,
    payment_month: '2026-11',
    payment_date: null,
    invoice_month: null,
    ...overrides,
  }
}

function renderRows(rows: Transaction[]) {
  render(
    <TransactionsByDay
      rows={rows}
      categories={[CATEGORY]}
      cards={[CARD]}
      goals={[]}
      today={TODAY}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
    />,
  )
}

const listed = () => document.querySelector('[data-listed-totals]') as HTMLElement

afterEach(() => setValuesHidden(false))

describe('TransactionsByDay, mês de pagamento', () => {
  it('a compra paga noutro mês mostra o dia do vencimento: "paga em 05/01"', () => {
    const onCard = { payment_method: 'credit_card', card_id: 7 } as const
    renderRows([
      row({
        id: 1,
        description: 'No cartão',
        date: '2026-12-20',
        payment_month: '2027-01',
        payment_date: '2027-01-05',
        ...onCard,
      }),
      row({ id: 2, description: 'No Pix' }),
    ])
    const cardRow = screen.getByText('No cartão').closest('li')!
    expect(within(cardRow).getByText('paga em 05/01')).toBeInTheDocument()
    const pixRow = screen.getByText('No Pix').closest('li')!
    expect(within(pixRow).queryByText(/paga em/)).not.toBeInTheDocument()
  })

  it('a compra paga no mesmo mês da compra fica sem etiqueta', () => {
    const onCard = { payment_method: 'credit_card', card_id: 7 } as const
    renderRows([
      row({
        description: 'No cartão',
        date: '2026-12-02',
        payment_month: '2026-12',
        payment_date: '2026-12-10',
        ...onCard,
      }),
    ])
    expect(screen.queryByText(/paga em/)).not.toBeInTheDocument()
  })

  it('o rodapé soma as linhas listadas (pela data da compra), não o caixa do mês', () => {
    renderRows([row({})])
    expect(listed()).toHaveTextContent(/Despesas listadas/)
  })
})

describe('TransactionsByDay, poupança', () => {
  it('o aporte na Poupança sai na cor do grupo, sem seta, e o rodapé o separa das despesas', () => {
    renderRows([
      row({ id: 1, description: 'Mercado do bairro', amount_cents: 10_000 }),
      row({ id: 2, description: 'Reserva', amount_cents: 50_000, bucket: 'savings' }),
    ])
    const reserve = screen.getByText('Reserva').closest('li')!
    expect(within(reserve).getByText('R$ 500,00').closest('.text-savings')).not.toBeNull()
    expect(reserve.textContent).not.toMatch(/[↑↓]/)
    expect(listed()).toHaveTextContent(/Despesas listadas: saída, ↓ R\$ 100,00/)
    expect(listed()).toHaveTextContent(/Investimentos listados: R\$ 500,00/)
  })

  it('sem aporte na lista, o rodapé não fala de investimentos', () => {
    renderRows([row({})])
    expect(screen.queryByText(/Investimentos listados/)).not.toBeInTheDocument()
  })
})

describe('TransactionsByDay, os dias', () => {
  const today = [
    row({ id: 3, description: 'Almoço', amount_cents: 4290, date: TODAY }),
    row({ id: 2, description: 'Ônibus', amount_cents: 1500, date: TODAY }),
  ]

  it('cada dia é uma seção com o título e a lista das linhas', () => {
    renderRows([...today, row({ id: 1, description: 'Padaria', date: '2026-12-30' })])
    const day = screen.getByRole('region', { name: 'Hoje' })
    expect(within(day).getAllByRole('listitem')).toHaveLength(2)
    expect(within(screen.getByRole('region', { name: 'Ontem' })).getAllByRole('listitem')).toHaveLength(1)
  })

  it('o título do dia diz quanto saiu', () => {
    renderRows(today)
    expect(screen.getByRole('region', { name: 'Hoje' })).toHaveTextContent('saiu R$ 57,90')
  })

  it('num dia só com entrada, diz entrou', () => {
    renderRows([row({ description: 'Salário', kind: 'income', bucket: null, amount_cents: 720_000, date: TODAY })])
    expect(screen.getByRole('region', { name: 'Hoje' })).toHaveTextContent('entrou R$ 7.200,00')
  })

  it('cada linha mostra a categoria e o pagamento embaixo da descrição', () => {
    renderRows([
      row({ id: 1, description: 'No Pix', date: TODAY }),
      row({ id: 2, description: 'No cartão', date: TODAY, payment_method: 'credit_card', card_id: 7 }),
    ])
    expect(screen.getByText('No Pix').closest('li')).toHaveTextContent('🛒 Mercado · Pix')
    expect(screen.getByText('No cartão').closest('li')).toHaveTextContent('🛒 Mercado · Nubank')
  })

  it('com o olho fechado, o total do dia não mostra o valor', () => {
    setValuesHidden(true)
    renderRows(today)
    const day = screen.getByRole('region', { name: 'Hoje' })
    expect(day).not.toHaveTextContent('57,90')
    expect(day).toHaveTextContent('valor oculto')
  })
})
