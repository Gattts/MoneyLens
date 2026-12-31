import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { occurrence } from '@/features/dashboard/test-data'
import { useConfirmFixa } from '@/features/recurring/useConfirmFixa'
import { card, entry, invoice } from '@/features/today/test-data'
import { api, ApiError } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { PendingOccurrence, Transaction } from '@/lib/types'

import { MonthCalendar } from './MonthCalendar'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      transactions: { ...original.api.transactions, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      recurring: { ...original.api.recurring, confirm: vi.fn() },
    },
  }
})

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ')

const TODAY = '2026-12-30'
const NUBANK = card({ id: 1, name: 'Nubank' })
const INTER = card({ id: 3, name: 'Inter' })

function Harness({ month, pending }: { month: string; pending: PendingOccurrence[] }) {
  const confirming = useConfirmFixa()
  return <MonthCalendar month={month} today={TODAY} pending={pending} confirming={confirming} />
}

function show({ month = '2026-12', pending = [] as PendingOccurrence[] } = {}) {
  const user = userEvent.setup({ advanceTimers: () => {} })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const tree = (props: { month: string; pending: PendingOccurrence[] }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Harness {...props} />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const view = render(tree({ month, pending }))
  return {
    user,
    rerender: (next: { month: string; pending?: PendingOccurrence[] }) =>
      view.rerender(tree({ month: next.month, pending: next.pending ?? [] })),
  }
}

const day = (name: RegExp) => screen.findByRole('button', { name })
const panel = () => screen.getByRole('region', { name: /-feira|Sábado|Domingo/ })

describe('MonthCalendar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-30T12:00:00'))
    vi.mocked(api.transactions.list).mockReset().mockResolvedValue([])
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
    vi.mocked(api.cards.invoice).mockReset().mockRejectedValue(new ApiError(404, 'Nenhuma fatura vence neste mês.'))
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockResolvedValue({} as Transaction)
  })
  afterEach(() => {
    vi.useRealTimers()
    setValuesHidden(false)
  })

  it('pinta o dia pelo gasto e lê o nome dele', async () => {
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, description: 'Almoço', date: '2026-12-14', amount_cents: 12_000 }),
      entry({ id: 2, description: 'Pão', date: '2026-12-15', amount_cents: 1_000 }),
    ])
    show()
    const fourteenth = await day(/^14 de dezembro/)
    expect(plain(fourteenth.getAttribute('aria-label'))).toBe('14 de dezembro: R$ 120,00 em gastos')
    expect(fourteenth.querySelector('[data-spend="3"]')).not.toBeNull()
    expect((await day(/^15 de dezembro/)).querySelector('[data-spend="1"]')).not.toBeNull()
    expect((await day(/^16 de dezembro/)).querySelector('[data-spend="0"]')).not.toBeNull()
    expect(api.transactions.list).toHaveBeenCalledWith({ month: '2026-12' })
    expect(screen.getByRole('grid', { name: 'Dias de dezembro de 2026' })).toBeInTheDocument()
  })

  it('com o olho fechado, o nome do dia não diz o valor', async () => {
    setValuesHidden(true)
    vi.mocked(api.transactions.list).mockResolvedValue([entry({ id: 1, date: '2026-12-14', amount_cents: 12_000 })])
    show()
    expect((await day(/^14 de dezembro/)).getAttribute('aria-label')).toBe('14 de dezembro: com gastos')
  })

  it('no mês de hoje, hoje vem escolhido e o painel mostra os lançamentos dele', async () => {
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, description: 'Café', date: TODAY, amount_cents: 750 }),
      entry({ id: 2, description: 'Ontem', date: '2026-12-29', amount_cents: 900 }),
    ])
    show()
    expect(await screen.findByRole('heading', { level: 3, name: 'Quarta-feira, 30 de dezembro' })).toBeInTheDocument()
    expect(within(panel()).getByText('Café')).toBeInTheDocument()
    expect(within(panel()).queryByText('Ontem')).toBeNull()
    expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('30')
  })

  it('em outro mês, nenhum dia vem escolhido; o clique escolhe e mostra o painel', async () => {
    const { user } = show({ month: '2026-11' })
    await day(/^3 de novembro/)
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument()
    expect(screen.queryByRole('gridcell', { selected: true })).toBeNull()
    await user.click(await day(/^3 de novembro/))
    expect(screen.getByRole('heading', { level: 3, name: 'Terça-feira, 3 de novembro' })).toBeInTheDocument()
  })

  it('as setas andam sem escolher; Enter escolhe; o Tab para uma vez só; não sai do mês', async () => {
    const { user } = show()
    await day(/^30 de dezembro/)
    await user.tab()
    expect(document.activeElement).toHaveAccessibleName(/^30 de dezembro/)
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toHaveAccessibleName(/^23 de dezembro/)
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Quarta-feira, 30 de dezembro')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Quarta-feira, 23 de dezembro')
    await user.keyboard('{End}')
    expect(document.activeElement).toHaveAccessibleName(/^26 de dezembro/)
    await user.keyboard('{Home}')
    expect(document.activeElement).toHaveAccessibleName(/^20 de dezembro/)
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toHaveAccessibleName(/^19 de dezembro/)
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(document.activeElement).toHaveAccessibleName(/^31 de dezembro/)
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toHaveAccessibleName(/^31 de dezembro/)
    // Uma parada só: o Tab seguinte sai da grade.
    await user.tab()
    expect(document.activeElement?.closest('[role="grid"]')).toBeNull()
  })

  it('a fixa a confirmar do dia confirma pelo painel; a no cartão, sem perguntar o dia', async () => {
    const pending = [
      occurrence({ rule_id: 5, description: 'Internet', date: '2026-12-02' }),
      occurrence({
        rule_id: 7,
        description: 'Streaming',
        date: '2026-12-02',
        payment_method: 'credit_card',
        card_id: 1,
      }),
      occurrence({ rule_id: 8, description: 'Salário', kind: 'income', date: '2026-12-31', amount_cents: 300_000 }),
    ]
    const { user } = show({ pending })
    const second = await day(/^2 de dezembro/)
    expect(second.getAttribute('aria-label')).toBe('2 de dezembro: 2 contas vencidas')
    expect((await day(/^31 de dezembro/)).getAttribute('aria-label')).toBe('31 de dezembro: 1 conta a vencer')
    await user.click(second)
    await user.click(within(panel()).getByRole('button', { name: 'Confirmar Streaming' }))
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(7, { month: '2026-12' })
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Confirmar Internet' })).toBeEnabled())
    await user.click(within(panel()).getByRole('button', { name: 'Confirmar Internet' }))
    expect(within(panel()).getByLabelText('Dia em que o dinheiro saiu')).toHaveValue('2026-12-02')
    const internet = within(panel()).getByText('Internet').closest('li')!
    expect(within(internet).getByText('era para 02/12')).toBeInTheDocument()
  })

  it('depois de confirmar pelo teclado no painel, o foco vai para o título do dia, e não para o body', async () => {
    let finish: (value: Transaction) => void = () => {}
    vi.mocked(api.recurring.confirm).mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    const streaming = occurrence({
      rule_id: 7,
      description: 'Streaming',
      date: '2026-12-31',
      payment_method: 'credit_card',
      card_id: 1,
    })
    const { user, rerender } = show({ pending: [streaming] })
    await user.click(await day(/^31 de dezembro/))
    within(panel()).getByRole('button', { name: 'Confirmar Streaming' }).focus()
    await user.keyboard('{Enter}')
    expect(api.recurring.confirm).toHaveBeenCalledOnce()
    // A lista nova chega antes de o Confirmar terminar (ele espera a atualização), já sem a fixa: o botão some.
    rerender({ month: '2026-12', pending: [] })
    await act(async () => finish({} as Transaction))
    await waitFor(() => expect(within(panel()).getByRole('heading', { level: 3 })).toHaveFocus())
  })

  it('a fatura vencida tem Marcar como paga, que abre a janela dela', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({
        card_id: 1,
        month: '2026-11',
        due_date: '2026-12-10',
        shown_due_date: '2026-12-10',
        status: 'overdue',
        remaining_cents: 50_000,
      }),
    )
    const { user } = show()
    const tenth = await day(/^10 de dezembro/)
    expect(tenth.getAttribute('aria-label')).toBe('10 de dezembro: 1 conta vencida')
    expect(api.cards.invoice).toHaveBeenCalledWith(1, { paidIn: '2026-12' })
    await user.click(tenth)
    const row = within(panel()).getByText('Fatura do Nubank').closest('li')!
    expect(within(row).getByText('venceu em 10/12, sem pagamento registrado')).toBeInTheDocument()
    expect(plain(within(row).getByText(/R\$/).textContent)).toBe('R$ 500,00')
    await user.click(within(row).getByRole('button', { name: 'Marcar como paga' }))
    expect(await screen.findByRole('dialog', { name: 'Fatura Nubank' })).toBeInTheDocument()
  })

  it('um cartão sem fatura no mês (404) não impede o calendário', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK, INTER])
    vi.mocked(api.cards.invoice).mockImplementation((id: number) =>
      id === 3
        ? Promise.resolve(invoice({ card_id: 3, shown_due_date: '2026-12-31', due_date: '2026-12-31' }))
        : Promise.reject(new ApiError(404, 'Nenhuma fatura vence neste mês.')),
    )
    show()
    expect((await day(/^31 de dezembro/)).getAttribute('aria-label')).toBe('31 de dezembro: 1 conta a vencer')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('outro erro na fatura oferece tentar de novo, que busca só o que falhou', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
    vi.mocked(api.cards.invoice)
      .mockRejectedValueOnce(new ApiError(500, 'Erro no servidor.'))
      .mockResolvedValue(invoice({ card_id: 1, shown_due_date: '2026-12-31', due_date: '2026-12-31' }))
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect((await day(/^31 de dezembro/)).getAttribute('aria-label')).toBe('31 de dezembro: 1 conta a vencer')
    expect(api.transactions.list).toHaveBeenCalledTimes(1)
  })

  it('trocando de mês, o calendário mostra o esqueleto até os lançamentos do mês novo chegarem', async () => {
    const { rerender } = show()
    await day(/^30 de dezembro/)
    vi.mocked(api.transactions.list).mockImplementation(() => new Promise(() => {}))
    rerender({ month: '2026-11' })
    await waitFor(() => expect(screen.queryByRole('button', { name: /de dezembro/ })).toBeNull())
    expect(screen.queryByRole('button', { name: /de novembro/ })).toBeNull()
  })

  it('dia sem nada diz Nada neste dia.', async () => {
    show()
    await screen.findByRole('heading', { level: 3, name: 'Quarta-feira, 30 de dezembro' })
    expect(within(panel()).getByText('Nada neste dia.')).toBeInTheDocument()
  })

  it('a legenda explica o ponto, o ponto vermelho e o tom', async () => {
    show()
    await day(/^30 de dezembro/)
    for (const text of ['A vencer', 'Vencida', 'Mais gasto']) expect(screen.getByText(text)).toBeInTheDocument()
  })
})
