import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import type { Card } from '@/lib/types'

import { CardPaymentActions } from './CardPaymentActions'
import { line } from './test-data'

const CARDS = [
  { id: 1, name: 'Fecha dia 20', archived: false, closing_day: 20 },
  { id: 2, name: 'Fecha dia 28', archived: false, closing_day: 28 },
] as Card[]

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, cards: { ...original.api.cards, invoiceMonth: vi.fn() } } }
})

// O mês da fatura aberta vem do backend, que conhece a regra de cada cartão.
const OPEN_ON_26_10: Record<number, string> = { 1: '2026-11', 2: '2026-10' }

function renderWithQueries(element: ReactElement) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {element}
    </QueryClientProvider>,
  )
}

const values = (select: HTMLElement) => [...(select as HTMLSelectElement).options].map((option) => option.value)

describe('CardPaymentActions', () => {
  beforeEach(() => {
    vi.mocked(api.cards.invoiceMonth)
      .mockReset()
      .mockImplementation((id: number) => Promise.resolve({ month: OPEN_ON_26_10[id] }))
  })

  it('as faturas oferecidas saem do fechamento do cartão escolhido', async () => {
    const user = userEvent.setup()
    const payment = line({ id: 5, status: 'skipped', skip_reason: 'card_payment', date: '2026-10-26' })
    renderWithQueries(<CardPaymentActions line={payment} cards={CARDS} onChanged={vi.fn()} />)
    const invoice = screen.getByLabelText('Fatura paga')
    expect(invoice).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Cartão do pagamento'), '1')
    // Em 26/10, a fatura aberta do cartão que fecha dia 20 é a de novembro; vem marcada a última fechada.
    await vi.waitFor(() => expect(values(invoice)).toEqual(['2026-09', '2026-10', '2026-11']))
    expect(invoice).toHaveValue('2026-10')
    expect(api.cards.invoiceMonth).toHaveBeenCalledWith(1, '2026-10-26')

    await user.selectOptions(invoice, '2026-11')
    await user.selectOptions(screen.getByLabelText('Cartão do pagamento'), '2')
    await vi.waitFor(() => expect(values(invoice)).toEqual(['2026-08', '2026-09', '2026-10']))
    expect(invoice).toHaveValue('2026-09')
  })

  it('a linha que repete um pagamento feito à mão só oferece É outro pagamento', () => {
    const repeated = line({ id: 6, status: 'skipped', skip_reason: 'card_payment', manual_payment: true })
    renderWithQueries(<CardPaymentActions line={repeated} cards={CARDS} onChanged={vi.fn()} />)
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['É outro pagamento'])
    expect(screen.queryByLabelText('Cartão do pagamento')).not.toBeInTheDocument()
  })

  it('É outro pagamento abre a escolha do cartão e da fatura, nunca o Não é pagamento', async () => {
    const user = userEvent.setup()
    const repeated = line({ id: 6, status: 'skipped', skip_reason: 'card_payment', manual_payment: true })
    renderWithQueries(<CardPaymentActions line={repeated} cards={CARDS} onChanged={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'É outro pagamento' }))
    expect(screen.getByLabelText('Cartão do pagamento')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar pagamento' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Não é pagamento' })).not.toBeInTheDocument()
  })
})
