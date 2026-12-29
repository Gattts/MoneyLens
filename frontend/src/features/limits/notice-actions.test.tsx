import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { todayIso } from '@/lib/dates'
import type { Card, Category, Invoice, Notice } from '@/lib/types'

import { AlertBell } from './AlertBell'
import { AlertsProvider } from './AlertsPanel'
import { alerts, notice, notices } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      alerts: { list: vi.fn(), read: vi.fn() },
      notices: { list: vi.fn(), read: vi.fn(), close: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
      recurring: { ...original.api.recurring, confirm: vi.fn(), create: vi.fn() },
      transactions: { ...original.api.transactions, remove: vi.fn() },
    },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

const CARD = { id: 7, name: 'Inter', archived: false, current_invoice: { month: '2026-10' } } as Card
const CATEGORY: Category = {
  id: 1,
  name: 'Assinaturas',
  icon: '📺',
  description: '',
  kind: 'expense',
  default_bucket: 'wants',
  archived: false,
}
const INVOICE = {
  card_id: 7,
  month: '2026-09',
  closing_date: '2026-09-20',
  closing_source: 'predicted',
  due_date: '2026-09-30',
  shown_due_date: '2026-09-30',
  due_source: 'predicted',
  can_edit_closing: false,
  can_edit_due: false,
  also_due: [],
  period_start: '2026-08-20',
  period_end: '2026-09-19',
  total_cents: 7_880,
  status: 'overdue',
  paid_cents: 0,
  remaining_cents: 7_880,
  paid_on: null,
  transactions: [],
  payments: [],
  neighbors: [],
} as Invoice

const duplicate = (overrides: Partial<Notice> = {}) =>
  notice({
    id: 5,
    kind: 'duplicate_charge',
    data: {
      description: 'UBER *TRIP',
      amount_cents: 2_390,
      dates: ['2026-11-10', '2026-11-10'],
      transaction_ids: [10, 11],
    },
    ...overrides,
  })
const spotify = notice({
  id: 6,
  kind: 'new_recurring',
  data: {
    description: 'Spotify',
    amount_cents: 2_190,
    months: ['2026-09', '2026-10', '2026-11'],
    category_id: 1,
    bucket: 'wants',
    day_of_month: 12,
    payment_method: 'credit_card',
    card_id: 7,
    start_month: '2026-12',
  },
})

async function openBell(items: Notice[]) {
  vi.mocked(api.notices.list).mockResolvedValue(notices(items))
  vi.mocked(api.notices.read).mockResolvedValue(
    notices(items.map((item) => ({ ...item, read_at: '2026-10-27T14:00:00Z' }))),
  )
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AlertsProvider>
          <AlertBell />
        </AlertsProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await user.click(await screen.findByRole('button', { name: 'Avisos' }))
  return { user, panel: await screen.findByRole('dialog') }
}

describe('ações dos avisos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([]))
    vi.mocked(api.cards.list).mockResolvedValue([CARD])
    vi.mocked(api.cards.invoice).mockResolvedValue(INVOICE)
    vi.mocked(api.categories.list).mockResolvedValue([CATEGORY])
    vi.mocked(api.notices.close).mockResolvedValue(notices([]))
  })

  it('Marcar como paga abre a fatura do cartão no mês do aviso', async () => {
    const { user, panel } = await openBell([
      notice({ data: { card_id: 7, card_name: 'Inter', invoice_month: '2026-09' } }),
    ])
    await user.click(await within(panel).findByRole('button', { name: 'Marcar como paga' }))
    expect(await screen.findByRole('dialog', { name: 'Fatura Inter' })).toBeInTheDocument()
    expect(api.cards.invoice).toHaveBeenCalledWith(7, { month: '2026-09' })
  })

  it('sem o cartão, o aviso de fatura não mostra Marcar como paga', async () => {
    const { panel } = await openBell([
      notice({ id: 1, data: { card_id: 7, card_name: 'Inter' } }),
      notice({ id: 2, data: { card_id: 99, card_name: 'Antigo' } }),
    ])
    expect(await within(panel).findAllByRole('button', { name: 'Marcar como paga' })).toHaveLength(1)
    const old = within(panel)
      .getByText(/Fatura do Antigo/)
      .closest('li') as HTMLElement
    expect(within(old).queryByRole('button', { name: 'Marcar como paga' })).not.toBeInTheDocument()
  })

  it('Confirmar confirma a fixa de hoje no mês do aviso', async () => {
    const internet = notice({
      kind: 'recurring_due_today',
      data: { rule_id: 4, description: 'Internet', month: '2026-11', due_date: todayIso(), amount_cents: 9_990 },
    })
    const { user, panel } = await openBell([internet])
    await user.click(await within(panel).findByRole('button', { name: 'Confirmar Internet' }))
    expect(api.recurring.confirm).toHaveBeenCalledWith(4, { month: '2026-11' })
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('“Internet” confirmada.'))
  })

  it('a fixa vencida pede o dia em que o dinheiro saiu', async () => {
    const rent = notice({
      kind: 'recurring_overdue',
      data: { rule_id: 3, description: 'Aluguel', month: '2026-11', due_date: '2026-11-10', amount_cents: 180_000 },
    })
    const { user, panel } = await openBell([rent])
    await user.click(await within(panel).findByRole('button', { name: 'Confirmar Aluguel' }))
    expect(api.recurring.confirm).not.toHaveBeenCalled()
    expect(within(panel).getByLabelText('Dia em que o dinheiro saiu')).toHaveValue('2026-11-10')
    await user.click(within(panel).getByRole('button', { name: 'Confirmar Aluguel' }))
    expect(api.recurring.confirm).toHaveBeenCalledWith(3, { month: '2026-11', date: '2026-11-10' })
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('“Aluguel” confirmada.'))
  })

  it('É duplicada pede confirmação e exclui o lançamento mais novo', async () => {
    const { user, panel } = await openBell([duplicate()])
    await user.click(await within(panel).findByRole('button', { name: 'É duplicada' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Excluir uma das duas cobranças de 10/11?' })
    expect(within(confirm).getByText(/Fica só uma cobrança de UBER \*TRIP R\$\s23,90\./)).toBeInTheDocument()
    expect(api.transactions.remove).not.toHaveBeenCalled()
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }))
    expect(api.transactions.remove).toHaveBeenCalledWith(11)
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lançamento excluído.'))
  })

  it('Não é e Agora não fecham o aviso', async () => {
    vi.mocked(api.notices.close).mockResolvedValue(notices([duplicate({ closed_at: '2026-10-27T12:00:00Z' }), spotify]))
    const { user, panel } = await openBell([duplicate(), spotify])
    await user.click(await within(panel).findByRole('button', { name: 'Não é' }))
    expect(api.notices.close).toHaveBeenCalledWith(5)
    await user.click(within(panel).getByRole('button', { name: 'Agora não' }))
    expect(api.notices.close).toHaveBeenCalledWith(6)
  })

  it('Virar fixa abre o formulário preenchido', async () => {
    const { user, panel } = await openBell([spotify])
    await user.click(await within(panel).findByRole('button', { name: 'Virar fixa' }))
    const form = await screen.findByRole('dialog', { name: 'Nova fixa' })
    expect(within(form).getByLabelText('Descrição')).toHaveValue('Spotify')
    expect(within(form).getByLabelText('Valor')).toHaveValue('21,90')
    expect(within(form).getByLabelText('Dia do mês')).toHaveValue(12)
    expect(within(form).getByLabelText('Começa em')).toHaveValue('12/2026')
    await user.click(within(form).getByRole('button', { name: 'Salvar' }))
    expect(api.recurring.create).toHaveBeenCalledWith({
      description: 'Spotify',
      kind: 'expense',
      amount_cents: 2_190,
      category_id: 1,
      bucket: 'wants',
      day_of_month: 12,
      payment_method: 'credit_card',
      card_id: 7,
      start_month: '2026-12',
      end_month: null,
      notes: '',
    })
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Fixa criada.'))
  })

  it('aviso fechado não mostra ações', async () => {
    const { panel } = await openBell([duplicate({ closed_at: '2026-10-27T12:00:00Z' })])
    expect(await within(panel).findByText('Resolvido')).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Não é' })).not.toBeInTheDocument()
  })

  const short = {
    ...notice({ id: 9, kind: 'leftover_short' }),
    data: {
      horizon: '2026-12-24',
      negative_on: '2026-12-10',
      balance_cents: -15_000,
      item_kind: 'recurring',
      description: 'Aluguel',
    },
  } satisfies Notice

  it('aviso de sobra leva ao Resumo e fecha o sino', async () => {
    const { user, panel } = await openBell([short])
    const link = await within(panel).findByRole('link', { name: 'Ver no Resumo' })
    expect(link).toHaveAttribute('href', '/financas')
    await user.click(link)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('o X fecha o aviso de sobra', async () => {
    const { user, panel } = await openBell([short])
    await user.click(await within(panel).findByRole('button', { name: 'Fechar aviso' }))
    expect(api.notices.close).toHaveBeenCalledWith(9)
    expect(await within(panel).findByText('Nenhum aviso ainda.')).toBeInTheDocument()
  })
})
