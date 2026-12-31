import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { leftover, leftoverItem, RENT, withoutBalance } from '@/features/dashboard/test-data'
import { api } from '@/lib/api'
import type { PendingFixa, Transaction } from '@/lib/types'

import { MoneyCard } from './MoneyCard'
import { entry } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      leftover: { get: vi.fn() },
      transactions: { ...original.api.transactions, list: vi.fn() },
    },
  }
})

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ')

const TODAY = '2026-11-30'
const OVERDUE = leftoverItem({
  date: TODAY,
  kind: 'invoice',
  name: 'Nubank',
  amount_cents: -50_000,
  card_id: 1,
  invoice_month: '2026-11',
  paid_by_other: false,
  status: 'overdue',
  due_date: '2026-11-25',
  closing_date: '2026-11-18',
  prepaid_cents: 0,
})
const fixa = (overrides: Partial<PendingFixa>): PendingFixa => ({
  rule_id: 3,
  description: 'Internet',
  date: '2026-11-20',
  amount_cents: -9_990,
  ...overrides,
})

function show({ onOpenBalance = vi.fn() } = {}) {
  const user = userEvent.setup({ advanceTimers: () => {} })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <MoneyCard today={TODAY} onOpenBalance={onOpenBalance} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { user, onOpenBalance }
}

const sum = (label: string | RegExp) => plain(screen.getByText(label).nextElementSibling?.textContent)
const rows = (title: string) => within(screen.getByRole('list', { name: title })).getAllByRole('listitem')

describe('MoneyCard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T12:00:00'))
    vi.mocked(api.leftover.get)
      .mockReset()
      .mockResolvedValue(leftover({ items: [RENT] }))
    vi.mocked(api.transactions.list).mockReset().mockResolvedValue([])
  })
  afterEach(() => vi.useRealTimers())

  it('mostra o saldo de hoje e de quando ele é', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 2, name: 'Dinheiro' })).toBeInTheDocument()
    expect(plain((await screen.findByText('Saldo de hoje')).nextElementSibling?.textContent)).toBe('R$ 600,00')
    expect(screen.getByText('a partir do saldo de 30/11')).toBeInTheDocument()
    const finance = screen.getByRole('link', { name: 'Finanças' })
    expect(finance).toHaveAttribute('href', '/financas')
    expect(finance).toHaveTextContent('Finanças →')
  })

  it('saldo negativo sai com a seta e o aviso em cor de atenção', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [RENT], today_cents: -5_000, end_cents: -80_000 }))
    show()
    expect(plain((await screen.findByText('Saldo de hoje')).nextElementSibling?.textContent)).toBe(
      'negativo, ↓ R$ 50,00',
    )
    expect(screen.getByText('Já está negativo')).toHaveClass('text-warning')
  })

  it('sem saldo, o número vira o botão Informar saldo', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(withoutBalance({ items: [RENT] }))
    const { user, onOpenBalance } = show()
    await user.click(await screen.findByRole('button', { name: 'Informar saldo' }))
    expect(onOpenBalance).toHaveBeenCalledOnce()
    expect(screen.queryByText(/a partir do saldo/)).toBeNull()
  })

  it('as somas de hoje e o que ainda sai até a véspera do salário', async () => {
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, amount_cents: 2_000 }),
      entry({ id: 2, bucket: 'savings', amount_cents: 5_000 }),
      entry({ id: 3, amount_cents: 7_000, date: '2026-11-29' }),
    ])
    show()
    await screen.findByText('Hoje saíram')
    expect(api.transactions.list).toHaveBeenCalledWith({ month: '2026-11' })
    // O rótulo já diz a direção: o leitor de tela não ouve "saída" de novo.
    expect(sum('Hoje saíram')).toBe('↓ R$ 20,00')
    expect(sum('Hoje entraram')).toBe('R$ 0,00')
    expect(sum('Ainda saem até 24/12')).toBe('↓ R$ 750,00')
  })

  it('com fixas e faturas a resolver, o card Dinheiro não mostra Para resolver', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [RENT, OVERDUE], pending_until_today: [fixa({})] }))
    show()
    await screen.findByText('Saldo de hoje')
    expect(screen.queryByText('Para resolver')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Confirmar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Marcar como paga/ })).not.toBeInTheDocument()
  })

  it('Lançados hoje mostra os 3 últimos e leva para Lançamentos', async () => {
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, description: 'Padaria' }),
      entry({ id: 4, description: 'Salário', kind: 'income', bucket: null, amount_cents: 300_000 }),
      entry({ id: 2, description: 'Mercado', amount_cents: 15_000 }),
      entry({ id: 3, description: 'Uber', amount_cents: 2_300 }),
      entry({ id: 5, description: 'Ontem', date: '2026-11-29' }),
    ])
    show()
    await screen.findByRole('heading', { name: 'Lançados hoje' })
    expect(rows('Lançados hoje').map((row) => plain(row.textContent))).toEqual([
      'Salárioentrada, ↑ R$ 3.000,00',
      'Ubersaída, ↓ R$ 23,00',
      'Mercadosaída, ↓ R$ 150,00',
    ])
    expect(screen.getByRole('link', { name: 'Ver todos' })).toHaveAttribute('href', '/lancamentos')
  })

  it('sem nada lançado hoje, essa parte não aparece', async () => {
    show()
    await screen.findByText('Hoje saíram')
    expect(screen.queryByRole('heading', { name: 'Lançados hoje' })).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('enquanto a sobra ou os lançamentos não chegam, o card mostra o esqueleto', async () => {
    vi.mocked(api.transactions.list).mockImplementation(() => new Promise<Transaction[]>(() => {}))
    show()
    expect(await screen.findByRole('heading', { level: 2, name: 'Dinheiro' })).toBeInTheDocument()
    expect(screen.getByLabelText('Carregando')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Saldo de hoje')).toBeNull()
  })

  it('com o Vai sobrar já aqui e os lançamentos ainda chegando, o card segue no esqueleto', async () => {
    vi.mocked(api.transactions.list).mockImplementation(() => new Promise<Transaction[]>(() => {}))
    show()
    await waitFor(() => expect(api.leftover.get).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.getByLabelText('Carregando')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Saldo de hoje')).toBeNull()
  })

  it('com erro, Tentar de novo busca outra vez', async () => {
    vi.mocked(api.leftover.get).mockRejectedValueOnce(new Error('fora do ar'))
    vi.mocked(api.transactions.list).mockRejectedValueOnce(new Error('fora do ar'))
    const { user } = show()
    // O erro chega ao leitor de tela.
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para carregar. Tentar de novo')
    await user.click(await screen.findByRole('button', { name: 'Não deu para carregar. Tentar de novo' }))
    expect(await screen.findByText('a partir do saldo de 30/11')).toBeInTheDocument()
    expect(api.leftover.get).toHaveBeenCalledTimes(2)
    expect(api.transactions.list).toHaveBeenCalledTimes(2)
  })
})
