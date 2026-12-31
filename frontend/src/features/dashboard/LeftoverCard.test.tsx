import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Card, Invoice, Transaction } from '@/lib/types'

import { expectNoMaskSpoken } from '@/test/spoken-text'

import { LeftoverCard } from './LeftoverCard'
import { leftover, leftoverItem, PICPAY, withoutBalance } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      leftover: { get: vi.fn() },
      accountBalance: { save: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      recurring: { ...original.api.recurring, confirm: vi.fn() },
    },
  }
})

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

const ARCHIVED_PICPAY = {
  id: 2,
  name: 'PicPay',
  archived: true,
  closing_day: 26,
  due_day: 5,
  current_invoice: { month: '2026-12' },
} as Card

const NOVEMBER: Invoice = {
  card_id: 2,
  month: '2026-11',
  closing_date: '2026-11-26',
  closing_source: 'predicted',
  due_date: '2026-12-07',
  shown_due_date: '2026-12-07',
  due_source: 'predicted',
  can_edit_closing: false,
  can_edit_due: false,
  also_due: [],
  period_start: '2026-10-26',
  period_end: '2026-11-25',
  total_cents: 30_000,
  status: 'overdue',
  paid_cents: 0,
  remaining_cents: 30_000,
  paid_on: null,
  transactions: [],
  payments: [],
  neighbors: [],
}

function renderCard() {
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <LeftoverCard />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return user
}

const lineText = (row: HTMLElement) => plain(within(row).getByText(/^\d\d\/\d\d · /).textContent)

describe('LeftoverCard', () => {
  beforeEach(() => {
    vi.mocked(api.leftover.get).mockReset().mockResolvedValue(leftover())
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([ARCHIVED_PICPAY])
    vi.mocked(api.cards.invoice).mockReset().mockResolvedValue(NOVEMBER)
  })

  it.each([
    ['com saldo', leftover()],
    ['sem saldo', withoutBalance()],
  ])('com o olho fechado, %s, nenhum valor do card é lido como bolinhas', async (_, data) => {
    vi.mocked(api.leftover.get).mockResolvedValue(data)
    setValuesHidden(true)
    try {
      const { container } = render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <LeftoverCard />
          </MemoryRouter>
        </QueryClientProvider>,
      )
      await screen.findAllByRole('listitem')
      expectNoMaskSpoken(container)
    } finally {
      setValuesHidden(false)
    }
  })

  it('com saldo mostra o saldo de hoje, as linhas e o rodapé', async () => {
    renderCard()
    expect(plain((await screen.findByText(/^Saldo de hoje/)).textContent)).toBe(
      'Saldo de hoje: R$ 600,00 · a partir do saldo de 30/11',
    )
    expect(screen.getByText('Até o próximo salário')).toBeInTheDocument()
    const rows = screen.getAllByRole('listitem')
    expect(rows.map(lineText)).toEqual([
      '07/12 · Fatura do PicPay · saída, ↓ R$ 300,00 · fica R$ 300,00',
      '10/12 · Aluguel · saída, ↓ R$ 450,00 · fica negativo, ↓ R$ 150,00',
      '14/12 · Fatura do Inter · R$ 0,00 · fica negativo, ↓ R$ 150,00',
    ])
    expect(within(rows[1]).getByText('R$ 150,00').parentElement).toHaveClass('text-expense')
    expect(within(rows[2]).getByText('fecha 05/12 · já antecipado')).toBeInTheDocument()
    expect(plain(screen.getByText(/^Vai faltar/).textContent)).toBe('Vai faltar R$ 150,00 até 24/12')
    expect(screen.getByText('Fica negativo em 10/12')).toBeInTheDocument()
    expect(
      screen.getByText('Não conta o gasto do dia a dia que ainda vai acontecer (mercado, transporte, comida).'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Atualizar saldo' })).toBeInTheDocument()
  })

  it('sem saldo mostra a soma das saídas e pede o saldo', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(withoutBalance())
    renderCard()
    expect(await screen.findByRole('button', { name: 'Informar saldo' })).toBeInTheDocument()
    expect(screen.getByText('Informe quanto tem na conta para ver quanto sobra.')).toBeInTheDocument()
    expect(plain(screen.getByText(/^Até 24\/12 ainda saem/).textContent)).toBe(
      'Até 24/12 ainda saem R$ 750,00 em faturas, fixas e lançamentos.',
    )
    expect(screen.getAllByRole('listitem').map(lineText)).toEqual([
      '07/12 · Fatura do PicPay · saída, ↓ R$ 300,00',
      '10/12 · Aluguel · saída, ↓ R$ 450,00',
      '14/12 · Fatura do Inter · R$ 0,00',
    ])
    expect(screen.queryByText(/^Saldo de hoje/)).not.toBeInTheDocument()
  })

  it('sem itens mostra Nada a pagar', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({ items: [], end_cents: 60_000, first_negative: null, outflow_cents: 0 }),
    )
    renderCard()
    expect(await screen.findByText('Nada a pagar até 24/12.')).toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('saldo antigo com salário e sem salário', async () => {
    const salary = { description: 'Salário', amount_cents: 200_000, next_date: '2027-01-25', last_date: '2026-12-25' }
    const balance = { amount_cents: 60_000, as_of: '2026-11-30', stale: true }
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ salary, balance, horizon: '2027-01-24' }))
    const { unmount } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <LeftoverCard />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(
      await screen.findByText('Seu saldo é de 30/11, antes do salário de 25/12. Atualize para a conta ficar certa.'),
    ).toBeInTheDocument()
    unmount()
    const old = { amount_cents: 60_000, as_of: '2026-08-10', stale: true }
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ salary: null, balance: old }))
    renderCard()
    expect(await screen.findByText('Seu saldo é de 10/08. Atualize para a conta ficar certa.')).toBeInTheDocument()
  })

  it('fatura vencida de cartão arquivado abre a fatura', async () => {
    const overdue = { ...PICPAY, date: '2026-11-30', due_date: '2026-11-12', status: 'overdue' as const }
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [overdue] }))
    const user = renderCard()
    expect(await screen.findByText('venceu em 12/11, sem pagamento registrado')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Marcar como paga' }))
    expect(api.cards.invoice).toHaveBeenCalledWith(2, { month: '2026-11' })
  })

  it('só a fatura vencida oferece Marcar como paga', async () => {
    renderCard()
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Marcar como paga' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar Aluguel' })).not.toBeInTheDocument()
  })

  it('com duas ocorrências atrasadas da mesma fixa, confirmar a primeira não deixa a segunda com o dia dela', async () => {
    // Hoje é 01/12: o Aluguel de outubro e o de novembro estão atrasados; cada um confirma no mês da agenda.
    const october = leftoverItem({ date: '2026-12-01', rule_id: 3, scheduled_date: '2026-10-10' })
    const november = leftoverItem({ date: '2026-12-01', rule_id: 3, scheduled_date: '2026-11-10' })
    vi.mocked(api.leftover.get)
      .mockReset()
      .mockResolvedValueOnce(leftover({ items: [october, november] }))
      .mockResolvedValue(leftover({ items: [november] }))
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockResolvedValue({} as Transaction)
    const user = renderCard()
    const [first] = await screen.findAllByRole('listitem')
    await user.click(within(first).getByRole('button', { name: 'Confirmar Aluguel' }))
    await user.click(within(first).getByRole('button', { name: 'Confirmar Aluguel' }))
    expect(api.recurring.confirm).toHaveBeenCalledWith(3, { month: '2026-10', date: '2026-10-10' })
    await vi.waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1))
    expect(screen.queryByLabelText('Dia em que o dinheiro saiu')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar Aluguel' }))
    expect(screen.getByLabelText('Dia em que o dinheiro saiu')).toHaveValue('2026-11-10')
  })

  it('a fixa atrasada confirma ali mesmo, com o dia da agenda marcado', async () => {
    const late = leftoverItem({
      date: '2026-11-30',
      name: 'Salário',
      amount_cents: 200_000,
      rule_id: 3,
      scheduled_date: '2026-11-25',
    })
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [late] }))
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockResolvedValue({} as Transaction)
    const user = renderCard()
    expect(await screen.findByText('era para 25/11, ainda não confirmada')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar Salário' }))
    expect(screen.getByLabelText('Dia em que o dinheiro entrou')).toHaveValue('2026-11-25')
    await user.click(screen.getByRole('button', { name: 'Confirmar Salário' }))
    expect(api.recurring.confirm).toHaveBeenCalledWith(3, { month: '2026-11', date: '2026-11-25' })
  })

  it('fatura já cobrada com status pago não oferece Marcar como paga', async () => {
    const paid = { ...PICPAY, date: '2026-11-30', due_date: '2026-11-12', status: 'paid' as const }
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [paid] }))
    renderCard()
    expect(await screen.findAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Marcar como paga' })).not.toBeInTheDocument()
  })

  it('mais de 10 linhas mostra 10 e Ver mais 2 contas', async () => {
    const items = Array.from({ length: 12 }, (_, index) =>
      leftoverItem({ date: `2026-12-${String(index + 1).padStart(2, '0')}`, name: `Conta ${index + 1}` }),
    )
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items }))
    const user = renderCard()
    expect(await screen.findAllByRole('listitem')).toHaveLength(10)
    await user.click(screen.getByRole('button', { name: 'Ver mais 2 contas' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(12)
  })

  it('com 11 linhas, o Ver mais fala no singular', async () => {
    const items = Array.from({ length: 11 }, (_, index) =>
      leftoverItem({ date: `2026-12-${String(index + 1).padStart(2, '0')}`, name: `Conta ${index + 1}` }),
    )
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items }))
    renderCard()
    expect(await screen.findByRole('button', { name: 'Ver mais 1 conta' })).toBeInTheDocument()
  })

  it('com exatamente 10 linhas não há Ver mais', async () => {
    const items = Array.from({ length: 10 }, (_, index) =>
      leftoverItem({ date: `2026-12-${String(index + 1).padStart(2, '0')}`, name: `Conta ${index + 1}` }),
    )
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items }))
    renderCard()
    expect(await screen.findAllByRole('listitem')).toHaveLength(10)
    expect(screen.queryByRole('button', { name: /Ver mais/ })).not.toBeInTheDocument()
  })

  it('sem salário o título é Até o fim do mês', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ salary: null }))
    renderCard()
    expect(await screen.findByText('Até o fim do mês')).toBeInTheDocument()
  })

  it('erro oferece tentar de novo', async () => {
    vi.mocked(api.leftover.get).mockRejectedValue(new Error('falhou'))
    const user = renderCard()
    await user.click(await screen.findByRole('button', { name: 'Não deu para calcular. Tentar de novo' }))
    expect(api.leftover.get).toHaveBeenCalledTimes(2)
  })
})
