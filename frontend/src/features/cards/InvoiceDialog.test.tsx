import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api, ApiError } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import { todayIso } from '@/lib/dates'
import type { Card, Invoice, Transaction } from '@/lib/types'

import { expectNoMaskSpoken } from '@/test/spoken-text'

import { InvoiceDialog } from './InvoiceDialog'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      cards: { ...original.api.cards, invoice: vi.fn(), pay: vi.fn() },
      cardPayments: { remove: vi.fn() },
      transactions: { ...original.api.transactions, chooseInvoice: vi.fn() },
    },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

const CARD = {
  id: 7,
  name: 'Inter',
  current_invoice: { month: '2026-10' },
} as Card

function invoice(overrides: Partial<Invoice>): Invoice {
  return {
    card_id: 7,
    month: '2026-10',
    closing_date: '2026-10-20',
    closing_source: 'predicted',
    due_date: '2026-10-30',
    shown_due_date: '2026-10-30',
    due_source: 'predicted',
    can_edit_closing: false,
    can_edit_due: false,
    also_due: [],
    period_start: '2026-09-20',
    period_end: '2026-10-19',
    total_cents: 12_345,
    status: 'closed',
    paid_cents: 0,
    remaining_cents: 12_345,
    paid_on: null,
    transactions: [],
    payments: [],
    neighbors: [
      { month: '2026-09', shown_due_date: '2026-09-30' },
      { month: '2026-11', shown_due_date: '2026-11-30' },
    ],
    ...overrides,
  }
}

function renderDialog() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InvoiceDialog card={CARD} onClose={vi.fn()} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

describe('InvoiceDialog, mês inicial', () => {
  it('com month, a fatura abre naquele mês', async () => {
    vi.mocked(api.cards.invoice)
      .mockReset()
      .mockResolvedValue(invoice({ month: '2026-09' }))
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <InvoiceDialog card={CARD} month="2026-09" onClose={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Fatura de setembro de 2026')).toBeInTheDocument()
    expect(api.cards.invoice).toHaveBeenCalledWith(7, { month: '2026-09' })
  })
})

describe('InvoiceDialog, pagamentos', () => {
  beforeEach(() => {
    vi.mocked(api.cards.invoice).mockReset()
    vi.mocked(api.cards.pay)
      .mockReset()
      .mockResolvedValue(invoice({ status: 'paid', remaining_cents: 0 }))
    vi.mocked(api.cardPayments.remove).mockReset().mockResolvedValue(undefined)
  })

  it('com o olho fechado, nenhum valor da janela é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      vi.mocked(api.cards.invoice).mockResolvedValue(
        invoice({
          status: 'partially_paid',
          paid_cents: 2_345,
          remaining_cents: 10_000,
          payments: [{ id: 1, paid_on: '2026-10-25', amount_cents: 2_345, source: 'manual' }],
        }),
      )
      renderDialog()
      await screen.findByText(/^Pago em/)
      expectNoMaskSpoken(screen.getByRole('dialog'))
    } finally {
      setValuesHidden(false)
    }
  })

  it('fatura com crédito maior que as compras mostra o crédito, sem "-R$"', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ total_cents: -5_000, remaining_cents: 0 }))
    renderDialog()
    expect(await screen.findByText('crédito de R$ 50,00')).toBeInTheDocument()
    expect(screen.queryByText(/-R\$/)).toBeNull()
  })

  it('fatura fechada: marcar como paga com hoje e o que falta', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({}))
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Marcar como paga' }))
    expect(screen.getByLabelText('Data do pagamento')).toHaveValue(todayIso())
    expect(screen.getByLabelText('Valor pago')).toHaveValue('123,45')
    await user.click(screen.getByRole('button', { name: 'Salvar pagamento' }))
    expect(api.cards.pay).toHaveBeenCalledWith(7, {
      invoice_month: '2026-10',
      paid_on: todayIso(),
      amount_cents: 12_345,
    })
  })

  it('lista os pagamentos com a origem e só deixa excluir os feitos à mão ou pelo extrato', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({
        status: 'paid',
        paid_on: '2026-10-28',
        remaining_cents: 0,
        payments: [
          { id: 1, paid_on: '2026-10-25', amount_cents: 2_345, source: 'manual' },
          { id: 2, paid_on: '2026-10-26', amount_cents: 5_000, source: 'account_statement' },
          { id: 3, paid_on: '2026-10-28', amount_cents: 5_000, source: 'card_invoice' },
        ],
      }),
    )
    const user = renderDialog()
    expect(await screen.findByText('Paga em 28/10')).toBeInTheDocument()
    expect(screen.getByText(/à mão/)).toBeInTheDocument()
    expect(screen.getByText(/do extrato/)).toBeInTheDocument()
    expect(screen.getByText(/da fatura seguinte/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Excluir pagamento/ })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Marcar como paga' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Excluir pagamento de 25/10/2026' }))
    expect(api.cardPayments.remove).toHaveBeenCalledWith(1)
  })

  it('paid_before_tracking não oferece pagamento', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ status: 'paid_before_tracking' }))
    renderDialog()
    expect(await screen.findByText('Total')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Marcar como paga' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Antecipar pagamento' })).not.toBeInTheDocument()
  })

  it('fatura aberta oferece Antecipar pagamento com o que falta', async () => {
    const open = { status: 'open', total_cents: 40_000, paid_cents: 10_000, remaining_cents: 30_000 } as const
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice(open))
    const user = renderDialog()
    expect(screen.queryByRole('button', { name: 'Marcar como paga' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Antecipar pagamento' }))
    expect(screen.getByLabelText('Valor pago')).toHaveValue('300,00')
    expect(screen.getByLabelText('Data do pagamento')).toHaveAttribute('max', todayIso())
  })
})

describe('InvoiceDialog, fatura da compra', () => {
  const PURCHASE = {
    id: 41,
    description: 'Mercado',
    kind: 'expense',
    amount_cents: 5_000,
    date: '2026-10-05',
    category_id: 1,
    bucket: 'needs',
    payment_method: 'credit_card',
    card_id: 7,
    goal_id: null,
    notes: '',
    installment_group: null,
    installment_number: null,
    installment_total: null,
    recurring_rule_id: null,
    recurrence_month: null,
    payment_month: '2026-10',
    payment_date: '2026-10-17',
    invoice_month: null,
  } satisfies Transaction

  beforeEach(() => {
    vi.mocked(api.cards.invoice).mockReset()
    vi.mocked(api.transactions.chooseInvoice).mockReset()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
  })

  it('Mover leva a compra para a fatura anterior ou para a seguinte', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [PURCHASE] }))
    vi.mocked(api.transactions.chooseInvoice).mockResolvedValue([{ ...PURCHASE, invoice_month: '2026-11' }])
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    expect(
      screen.getByRole('button', { name: 'Para a fatura de setembro de 2026 (vence em 30/09)' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Para a fatura de novembro de 2026 (vence em 30/11)' }))
    expect(api.transactions.chooseInvoice).toHaveBeenCalledWith(41, '2026-11')
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Compra movida para a fatura de novembro de 2026 (vence em 30/11).'),
    )
  })

  it('na fatura que vence no mês seguinte, o botão e o pedido levam o mês da fatura: "dezembro de 2026 (vence em 05/01)"', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({
        month: '2026-11',
        transactions: [PURCHASE],
        neighbors: [
          { month: '2026-10', shown_due_date: '2026-11-05' },
          { month: '2026-12', shown_due_date: '2027-01-05' },
        ],
      }),
    )
    vi.mocked(api.transactions.chooseInvoice).mockResolvedValue([{ ...PURCHASE, invoice_month: '2026-12' }])
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    expect(
      screen.getByRole('button', { name: 'Para a fatura de outubro de 2026 (vence em 05/11)' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Para a fatura de dezembro de 2026 (vence em 05/01)' }))
    expect(api.transactions.chooseInvoice).toHaveBeenCalledWith(41, '2026-12')
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Compra movida para a fatura de dezembro de 2026 (vence em 05/01).'),
    )
  })

  it('compra sai com ↓ vermelho e estorno com ↑ verde, pela regra do dinheiro', async () => {
    const refund = {
      ...PURCHASE,
      id: 42,
      description: 'Estorno do mercado',
      kind: 'income',
      amount_cents: 1_000,
    } as const
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [PURCHASE, refund] }))
    renderDialog()
    const purchaseRow = (await screen.findByText('Mercado')).closest('li')!
    const refundRow = screen.getByText('Estorno do mercado').closest('li')!
    expect(purchaseRow).toHaveTextContent(/↓.*R\$ 50,00/)
    expect(purchaseRow.querySelector('.text-expense')).not.toBeNull()
    expect(refundRow).toHaveTextContent(/↑.*R\$ 10,00/)
    expect(refundRow.querySelector('.text-income')).not.toBeNull()
  })

  it('numa parcela, avisa que as seguintes foram junto', async () => {
    const parcel = { ...PURCHASE, installment_group: 'g', installment_number: 1, installment_total: 2 }
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [parcel] }))
    vi.mocked(api.transactions.chooseInvoice).mockResolvedValue([
      { ...parcel, invoice_month: '2026-09' },
      { ...parcel, id: 42, installment_number: 2, invoice_month: '2026-10' },
    ])
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    await user.click(screen.getByRole('button', { name: 'Para a fatura de setembro de 2026 (vence em 30/09)' }))
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Compra movida para a fatura de setembro de 2026 (vence em 30/09). As parcelas seguintes foram junto.',
      ),
    )
  })

  it('com o servidor de antes, sem as faturas vizinhas, a janela abre e não oferece Mover', async () => {
    const old: Partial<Invoice> = invoice({ transactions: [PURCHASE] })
    delete old.neighbors
    vi.mocked(api.cards.invoice).mockResolvedValue(old as Invoice)
    renderDialog()
    expect(await screen.findByText('Mercado')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mover Mercado' })).not.toBeInTheDocument()
  })

  it('a compra movida diz que a data é de outra fatura e pode voltar', async () => {
    const moved = { ...PURCHASE, date: '2026-09-05', invoice_month: '2026-10' }
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [moved] }))
    vi.mocked(api.transactions.chooseInvoice).mockResolvedValue([{ ...moved, invoice_month: null }])
    const user = renderDialog()
    expect(await screen.findByText('A data é de outra fatura; o banco cobrou nesta.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mover Mercado' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Voltar Mercado para a fatura da data' }))
    expect(api.transactions.chooseInvoice).toHaveBeenCalledWith(41, null)
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Compra de volta à fatura da data.'))
  })

  it('o erro da API vira aviso de erro', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [PURCHASE] }))
    vi.mocked(api.transactions.chooseInvoice).mockRejectedValue(
      new ApiError(422, 'A compra só pode ir para a fatura anterior ou para a seguinte à da data dela.'),
    )
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    await user.click(screen.getByRole('button', { name: 'Para a fatura de novembro de 2026 (vence em 30/11)' }))
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'A compra só pode ir para a fatura anterior ou para a seguinte à da data dela.',
      ),
    )
  })

  // Banca 15 (testador): depois de mover, as opções vizinhas e as travas enquanto o pedido corre.
  const NEXT = 'Para a fatura de novembro de 2026 (vence em 30/11)'
  const PREVIOUS = 'Para a fatura de setembro de 2026 (vence em 30/09)'

  function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((done) => {
      resolve = done
    })
    return { promise, resolve }
  }

  it('depois de mover, fecha as opções e busca a fatura de novo', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [PURCHASE] }))
    vi.mocked(api.transactions.chooseInvoice).mockResolvedValue([{ ...PURCHASE, invoice_month: '2026-11' }])
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    await user.click(screen.getByRole('button', { name: NEXT }))
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: NEXT })).not.toBeInTheDocument()
    await vi.waitFor(() => expect(api.cards.invoice).toHaveBeenCalledTimes(2))
  })

  it('as opções são vizinhas da fatura, não do mês de pagamento', async () => {
    // no cartão que vence no mês seguinte, o mês de pagamento não é o da fatura
    const purchase = { ...PURCHASE, payment_month: '2026-11' }
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ due_date: '2026-11-05', transactions: [purchase] }))
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    expect(screen.getByRole('button', { name: PREVIOUS })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: NEXT })).toBeInTheDocument()
  })

  it('as opções seguem a fatura mostrada enquanto a próxima carrega', async () => {
    const pending = deferred<Invoice>()
    vi.mocked(api.cards.invoice)
      .mockResolvedValueOnce(invoice({ transactions: [PURCHASE] }))
      .mockReturnValueOnce(pending.promise)
    const user = renderDialog()
    await screen.findByRole('button', { name: 'Mover Mercado' })
    await user.click(screen.getByRole('button', { name: 'Próxima fatura' }))
    await user.click(screen.getByRole('button', { name: 'Mover Mercado' }))
    expect(screen.getByRole('button', { name: PREVIOUS })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: NEXT })).toBeInTheDocument()
  })

  it('as opções travam enquanto o pedido corre', async () => {
    const pending = deferred<Transaction[]>()
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [PURCHASE] }))
    vi.mocked(api.transactions.chooseInvoice).mockReturnValue(pending.promise)
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    await user.click(screen.getByRole('button', { name: NEXT }))
    expect(screen.getByRole('button', { name: PREVIOUS })).toBeDisabled()
    expect(screen.getByRole('button', { name: NEXT })).toBeDisabled()
    pending.resolve([{ ...PURCHASE, invoice_month: '2026-11' }])
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled())
  })

  it('Voltar trava enquanto o pedido corre', async () => {
    const moved = { ...PURCHASE, date: '2026-09-05', invoice_month: '2026-10' }
    const pending = deferred<Transaction[]>()
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [moved] }))
    vi.mocked(api.transactions.chooseInvoice).mockReturnValue(pending.promise)
    const user = renderDialog()
    const back = await screen.findByRole('button', { name: 'Voltar Mercado para a fatura da data' })
    await user.click(back)
    expect(back).toBeDisabled()
    pending.resolve([{ ...moved, invoice_month: null }])
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled())
  })

  it('Mover abre e fecha as opções e diz se estão abertas', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [PURCHASE] }))
    const user = renderDialog()
    const move = await screen.findByRole('button', { name: 'Mover Mercado' })
    expect(move).toHaveAttribute('aria-expanded', 'false')
    await user.click(move)
    expect(move).toHaveAttribute('aria-expanded', 'true')
    await user.click(move)
    expect(move).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: NEXT })).not.toBeInTheDocument()
  })

  it('na última parcela, não fala de parcelas seguintes', async () => {
    const last = { ...PURCHASE, installment_group: 'g', installment_number: 2, installment_total: 2 }
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ transactions: [last] }))
    vi.mocked(api.transactions.chooseInvoice).mockResolvedValue([{ ...last, invoice_month: '2026-11' }])
    const user = renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Mover Mercado' }))
    await user.click(screen.getByRole('button', { name: NEXT }))
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Compra movida para a fatura de novembro de 2026 (vence em 30/11).'),
    )
  })
})
