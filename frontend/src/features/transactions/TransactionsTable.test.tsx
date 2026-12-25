import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { Card, Category, Transaction } from '@/lib/types'

import { TransactionsTable } from './TransactionsTable'

const CATEGORY = {
  id: 1,
  name: 'Mercado',
  icon: '🛒',
  kind: 'expense',
  default_bucket: 'needs',
  archived: false,
} as Category
const CARD = { id: 7, name: 'Nubank', closing_day: 29, due_day: 5 } as Card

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
    <TransactionsTable
      rows={rows}
      categories={[CATEGORY]}
      cards={[CARD]}
      goals={[]}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
    />,
  )
}

describe('TransactionsTable, mês de pagamento', () => {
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
    const cardRow = screen.getByText('No cartão').closest('tr')!
    expect(within(cardRow).getByText('paga em 05/01')).toBeInTheDocument()
    const pixRow = screen.getByText('No Pix').closest('tr')!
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
    expect(screen.getByText(/Despesas listadas/)).toBeInTheDocument()
  })
})

describe('TransactionsTable, poupança', () => {
  it('o aporte na Poupança sai na cor do grupo, sem seta, e o rodapé o separa das despesas', () => {
    renderRows([
      row({ id: 1, description: 'Mercado do bairro', amount_cents: 10_000 }),
      row({ id: 2, description: 'Reserva', amount_cents: 50_000, bucket: 'savings' }),
    ])
    const reserve = screen.getByText('Reserva').closest('tr')!
    expect(within(reserve).getByText('R$ 500,00').closest('.text-savings')).not.toBeNull()
    expect(reserve.textContent).not.toMatch(/[↑↓]/)
    const footer = document.querySelector('tfoot')!
    expect(footer).toHaveTextContent(/Despesas listadas: saída, ↓ R\$ 100,00/)
    expect(footer).toHaveTextContent(/Investimentos listados: R\$ 500,00/)
  })

  it('sem aporte na lista, o rodapé não fala de investimentos', () => {
    renderRows([row({})])
    expect(screen.queryByText(/Investimentos listados/)).not.toBeInTheDocument()
  })
})
