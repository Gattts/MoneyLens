import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { toFormValues } from '@/features/quick-entry/draft'
import type { Card, Category, Transaction, TransactionDraft } from '@/lib/types'

import { TransactionDialog } from './TransactionDialog'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  const list = () => vi.fn().mockResolvedValue([])
  return {
    ...original,
    api: {
      ...original.api,
      categories: { list: list() },
      cards: { list: list() },
      goals: { list: list() },
      transactions: { ...original.api.transactions, update: vi.fn(), create: vi.fn() },
    },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

function renderDialog(open: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <TransactionDialog open={open} onOpenChange={vi.fn()} month="2026-10" />
    </QueryClientProvider>,
  )
}

describe('TransactionDialog', () => {
  it('fechado, não busca nada no servidor', () => {
    renderDialog(false)
    expect(api.categories.list).not.toHaveBeenCalled()
    expect(api.cards.list).not.toHaveBeenCalled()
    expect(api.goals.list).not.toHaveBeenCalled()
  })

  it('aberto, busca categorias, cartões e metas para o formulário', async () => {
    renderDialog(true)
    await waitFor(() => expect(api.categories.list).toHaveBeenCalled())
    expect(api.cards.list).toHaveBeenCalled()
    expect(api.goals.list).toHaveBeenCalled()
  })
})

describe('TransactionDialog, a parcela movida para outra fatura', () => {
  const MARKET = { id: 1, name: 'Mercado', kind: 'expense', default_bucket: 'needs', archived: false } as Category
  const PARCEL = {
    id: 5,
    description: 'Notebook',
    kind: 'expense',
    amount_cents: 10_000,
    date: '2026-11-20',
    category_id: 1,
    bucket: 'needs',
    payment_method: 'credit_card',
    card_id: 7,
    goal_id: null,
    notes: '',
    installment_group: 'g',
    installment_number: 1,
    installment_total: 3,
    invoice_month: '2027-01',
    payment_date: '2027-01-05',
  } as Transaction

  function renderEdit(transaction: Transaction) {
    vi.mocked(api.categories.list).mockResolvedValue([MARKET])
    vi.mocked(api.cards.list).mockResolvedValue([{ id: 7, name: 'Nubank', archived: false } as Card])
    vi.mocked(api.transactions.update)
      .mockReset()
      .mockResolvedValue({ ...transaction, invoice_month: null })
    vi.mocked(toast.success).mockReset()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TransactionDialog open onOpenChange={vi.fn()} transaction={transaction} month="2026-11" />
      </QueryClientProvider>,
    )
    return userEvent.setup()
  }

  it('depois de mudar a data, o aviso diz que ela e as seguintes voltaram à fatura da data', async () => {
    const user = renderEdit(PARCEL)
    fireEvent.change(await screen.findByLabelText('Data'), { target: { value: '2026-11-25' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Lançamento atualizado. Ela e as parcelas seguintes voltaram à fatura da data.',
      ),
    )
    expect(api.transactions.update).toHaveBeenCalledWith(5, expect.objectContaining({ date: '2026-11-25' }))
  })

  it('sem mudar a data, o aviso é o de sempre', async () => {
    const user = renderEdit(PARCEL)
    await user.type(await screen.findByLabelText('Descrição'), ' novo')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lançamento atualizado.'))
  })

  it('a compra à vista movida (sem parcelas) não fala de parcelas seguintes', async () => {
    const single = { ...PARCEL, installment_group: null, installment_number: null, installment_total: null }
    const user = renderEdit(single as Transaction)
    fireEvent.change(await screen.findByLabelText('Data'), { target: { value: '2026-11-25' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(vi.mocked(toast.success).mock.calls[0][0]).not.toMatch(/parcelas seguintes/)
  })
})

describe('TransactionDialog, começando de um rascunho', () => {
  const MEAL = {
    id: 10,
    name: 'Comida fora',
    icon: '🍽️',
    kind: 'expense',
    default_bucket: 'wants',
    archived: false,
  } as Category
  const reading: TransactionDraft = {
    description: 'Almoço',
    kind: 'expense',
    amount_cents: 3200,
    installments: 1,
    date: '2026-12-29',
    payment_method: 'credit_card',
    card_id: 1,
    category_id: 10,
  }

  function renderDraft() {
    vi.mocked(api.categories.list).mockResolvedValue([MEAL])
    vi.mocked(api.cards.list).mockResolvedValue([{ id: 1, name: 'Nubank', archived: false } as Card])
    vi.mocked(api.transactions.create)
      .mockReset()
      .mockResolvedValue([{ id: 9 } as Transaction])
    vi.mocked(toast.success).mockReset()
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TransactionDialog
          open
          onOpenChange={onOpenChange}
          month="2026-12"
          draft={toFormValues(reading, [MEAL])}
          onSaved={onSaved}
        />
      </QueryClientProvider>,
    )
    return { user: userEvent.setup(), onSaved, onOpenChange }
  }

  it('começa do rascunho', async () => {
    const { user, onSaved } = renderDraft()
    expect(await screen.findByLabelText('Descrição')).toHaveValue('Almoço')
    expect(screen.getByLabelText('Valor')).toHaveValue('32,00')
    expect(screen.getByLabelText('Data')).toHaveValue('2026-12-29')
    expect(screen.getByLabelText('Categoria')).toHaveValue('10')
    expect(screen.getByLabelText('Cartão')).toHaveValue('1')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(api.transactions.create).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Almoço', amount_cents: 3200, category_id: 10, card_id: 1 }),
    )
    expect(toast.success).toHaveBeenCalledWith('Lançamento salvo.')
  })

  it('cancelar o rascunho não chama onSaved', async () => {
    const { user, onSaved, onOpenChange } = renderDraft()
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onSaved).not.toHaveBeenCalled()
    expect(api.transactions.create).not.toHaveBeenCalled()
  })
})
