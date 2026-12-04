import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Card } from '@/lib/types'

import { CardPaymentActions } from './CardPaymentActions'
import { line } from './test-data'

const CARDS = [
  { id: 1, name: 'Fecha dia 20', archived: false, closing_day: 20 },
  { id: 2, name: 'Fecha dia 28', archived: false, closing_day: 28 },
] as Card[]

const values = (select: HTMLElement) => [...(select as HTMLSelectElement).options].map((option) => option.value)

describe('CardPaymentActions', () => {
  it('as faturas oferecidas saem do fechamento do cartão escolhido', async () => {
    const user = userEvent.setup()
    const payment = line({ id: 5, status: 'skipped', skip_reason: 'card_payment', date: '2026-10-26' })
    render(<CardPaymentActions line={payment} cards={CARDS} onChanged={vi.fn()} />)
    const invoice = screen.getByLabelText('Fatura paga')
    expect(invoice).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Cartão do pagamento'), '1')
    // Em 26/10, a fatura aberta do cartão que fecha dia 20 é a de novembro; vem marcada a última fechada.
    expect(values(invoice)).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(invoice).toHaveValue('2026-10')

    await user.selectOptions(invoice, '2026-11')
    await user.selectOptions(screen.getByLabelText('Cartão do pagamento'), '2')
    expect(values(invoice)).toEqual(['2026-08', '2026-09', '2026-10'])
    expect(invoice).toHaveValue('2026-09')
  })
})
