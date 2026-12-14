import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api, ApiError } from '@/lib/api'
import type { Card, InvoiceSummary } from '@/lib/types'

import { InvoiceDatesForm } from './InvoiceDatesForm'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: { ...original.api, cards: { ...original.api.cards, saveDates: vi.fn(), previewDates: vi.fn() } },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

const CARD = { id: 7, name: 'Inter' } as Card
const OPEN = {
  month: '2027-01',
  closing_date: '2027-01-05',
  closing_source: 'predicted',
  due_date: '2027-01-12',
  due_source: 'predicted',
  can_edit_closing: true,
  can_edit_due: true,
  status: 'open',
} as InvoiceSummary

function renderForm(invoice: InvoiceSummary = OPEN) {
  const onDone = vi.fn()
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InvoiceDatesForm card={CARD} invoice={invoice} onDone={onDone} />
    </QueryClientProvider>,
  )
  return { user, onDone }
}

const closingField = () => screen.getByLabelText('Melhor dia de compra (fechamento)')
const dueField = () => screen.getByLabelText('Vencimento')

describe('InvoiceDatesForm', () => {
  beforeEach(() => {
    vi.mocked(api.cards.saveDates).mockReset().mockResolvedValue(CARD)
    vi.mocked(api.cards.previewDates).mockReset().mockResolvedValue({ moved: [] })
  })

  it('confirma as datas mostradas com "Está certo"', async () => {
    const { user, onDone } = renderForm()
    expect(closingField()).toHaveValue('2027-01-05')
    expect(dueField()).toHaveValue('2027-01-12')
    expect(screen.getByText('Num fim de semana ou feriado, o app conta o dia útil seguinte.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Está certo' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, {
      invoice_month: '2027-01',
      closing_date: '2027-01-05',
      due_date: '2027-01-12',
    })
    expect(api.cards.previewDates).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('mudar o vencimento leva o fechamento junto, até o fechamento ser mudado à mão', () => {
    renderForm()
    fireEvent.change(dueField(), { target: { value: '2027-01-14' } })
    expect(closingField()).toHaveValue('2027-01-07')
    fireEvent.change(closingField(), { target: { value: '2027-01-06' } })
    fireEvent.change(dueField(), { target: { value: '2027-01-15' } })
    expect(closingField()).toHaveValue('2027-01-06')
    expect(screen.getByRole('button', { name: 'Está certo' })).toBeDisabled()
  })

  it('lista as compras que mudam de fatura antes de salvar', async () => {
    vi.mocked(api.cards.previewDates).mockResolvedValue({
      moved: [
        {
          id: 1,
          description: 'Mercado',
          date: '2027-01-04',
          amount_cents: 12_000,
          from_month: '2027-01',
          to_month: '2027-02',
        },
      ],
    })
    const { user, onDone } = renderForm()
    fireEvent.change(closingField(), { target: { value: '2027-01-04' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    const body = { invoice_month: '2027-01', closing_date: '2027-01-04', due_date: '2027-01-12' }
    expect(api.cards.previewDates).toHaveBeenCalledWith(7, body)
    expect(await screen.findByText('1 compra muda de fatura:')).toBeInTheDocument()
    expect(plain(screen.getByText(/^Mercado 04\/01/).textContent)).toBe(
      'Mercado 04/01 (R$ 120,00) vai para a fatura de fevereiro de 2027',
    )
    expect(api.cards.saveDates).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Salvar mesmo assim' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, body)
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('salva direto quando nenhuma compra muda de fatura', async () => {
    const { user, onDone } = renderForm()
    fireEvent.change(dueField(), { target: { value: '2027-01-13' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, {
      invoice_month: '2027-01',
      closing_date: '2027-01-06',
      due_date: '2027-01-13',
    })
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('na fatura fechada que vai vencer, só o vencimento', async () => {
    const closed = { ...OPEN, status: 'closed', can_edit_closing: false } as InvoiceSummary
    const { user } = renderForm(closed)
    expect(screen.queryByLabelText('Melhor dia de compra (fechamento)')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Está certo' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, { invoice_month: '2027-01', due_date: '2027-01-12' })
  })

  it('mostra no campo a mensagem do servidor', async () => {
    const message = 'A data está a mais de 10 dias da prevista (12/01/2027). Confira se é desta fatura.'
    vi.mocked(api.cards.previewDates).mockRejectedValue(
      new ApiError(422, 'Confira os campos.', { due_date: message }, 'invalid'),
    )
    const { user, onDone } = renderForm()
    fireEvent.change(dueField(), { target: { value: '2027-01-30' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(dueField()).toHaveAttribute('aria-invalid', 'true')
    expect(onDone).not.toHaveBeenCalled()
  })
})
