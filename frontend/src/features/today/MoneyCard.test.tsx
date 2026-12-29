import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { leftover, leftoverItem, PICPAY, RENT, withoutBalance } from '@/features/dashboard/test-data'
import { api } from '@/lib/api'
import type { Invoice, PendingFixa, Transaction } from '@/lib/types'

import { MoneyCard } from './MoneyCard'
import { card, entry, invoice } from './test-data'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      leftover: { get: vi.fn() },
      transactions: { ...original.api.transactions, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      recurring: { ...original.api.recurring, confirm: vi.fn() },
    },
  }
})

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ')

const TODAY = '2026-11-30'
const NUBANK = card({ id: 1, name: 'Nubank' })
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
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([NUBANK])
    vi.mocked(api.cards.invoice).mockReset().mockResolvedValue(invoice())
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockResolvedValue({} as Transaction)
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

  it('fixa atrasada pede a data, e a de hoje confirma direto', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        items: [],
        pending_until_today: [fixa({}), fixa({ rule_id: 4, description: 'Academia', date: TODAY })],
      }),
    )
    const { user } = show()
    const [late, today] = await screen.findAllByRole('listitem')
    expect(within(late).getByText('era para 20/11')).toBeInTheDocument()
    expect(within(today).getByText('hoje')).toBeInTheDocument()
    await user.click(within(today).getByRole('button', { name: 'Confirmar Academia' }))
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(4, { month: '2026-11' })
    await user.click(within(late).getByRole('button', { name: 'Confirmar Internet' }))
    expect(within(late).getByLabelText('Dia em que o dinheiro saiu')).toHaveValue('2026-11-20')
    await user.click(within(late).getByRole('button', { name: 'Confirmar Internet' }))
    expect(api.recurring.confirm).toHaveBeenLastCalledWith(3, { month: '2026-11', date: '2026-11-20' })
  })

  it('fatura vencida tem Marcar como paga, que abre a janela da fatura', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [OVERDUE] }))
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
    )
    const { user } = show()
    const [row] = await screen.findAllByRole('listitem')
    expect(await within(row).findByText('venceu em 25/11, sem pagamento registrado')).toBeInTheDocument()
    expect(within(row).getByText('Fatura do Nubank')).toBeInTheDocument()
    expect(api.cards.invoice).toHaveBeenCalledWith(1, { month: '2026-11' })
    await user.click(await within(row).findByRole('button', { name: 'Marcar como paga' }))
    expect(await screen.findByRole('dialog', { name: 'Fatura Nubank' })).toBeInTheDocument()
  })

  it('fixa de entrada atrasada pede o dia em que o dinheiro entrou', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        items: [],
        pending_until_today: [fixa({ rule_id: 5, description: 'Salário', amount_cents: 300_000 })],
      }),
    )
    const { user } = show()
    const [row] = await screen.findAllByRole('listitem')
    await user.click(within(row).getByRole('button', { name: 'Confirmar Salário' }))
    expect(within(row).getByLabelText('Dia em que o dinheiro entrou')).toHaveValue('2026-11-20')
  })

  it('enquanto uma fixa confirma, os outros Confirmar ficam desligados', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        items: [],
        pending_until_today: [
          fixa({ rule_id: 4, description: 'Academia', date: TODAY }),
          fixa({ rule_id: 6, description: 'Seguro', date: TODAY }),
        ],
      }),
    )
    vi.mocked(api.recurring.confirm).mockImplementation(() => new Promise<Transaction>(() => {}))
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Confirmar Academia' }))
    expect(screen.getByRole('button', { name: 'Confirmar Seguro' })).toBeDisabled()
  })

  it('enquanto a lista nova não chega, os Confirmar seguem desligados', async () => {
    const both = [
      fixa({ rule_id: 4, description: 'Academia', date: TODAY }),
      fixa({ rule_id: 6, description: 'Seguro', date: TODAY }),
    ]
    let release: () => void = () => {}
    vi.mocked(api.leftover.get)
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            release = () => resolve(leftover({ items: [], pending_until_today: both.slice(1) }))
          }),
      )
      .mockResolvedValueOnce(leftover({ items: [], pending_until_today: both }))
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Confirmar Academia' }))
    expect(api.recurring.confirm).toHaveBeenCalledOnce()
    // O POST já respondeu; a lista nova ainda não voltou.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.getByRole('button', { name: 'Confirmar Seguro' })).toBeDisabled()
    await act(async () => release())
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirmar Academia' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Seguro' })).toBeEnabled())
  })

  it('depois de confirmar pelo teclado, o foco vai para Para resolver, e para Dinheiro quando a lista acaba', async () => {
    const both = [
      fixa({ rule_id: 4, description: 'Academia', date: TODAY }),
      fixa({ rule_id: 6, description: 'Seguro', date: TODAY }),
    ]
    vi.mocked(api.leftover.get)
      .mockResolvedValue(leftover({ items: [], pending_until_today: [] }))
      .mockResolvedValueOnce(leftover({ items: [], pending_until_today: both }))
      .mockResolvedValueOnce(leftover({ items: [], pending_until_today: both.slice(1) }))
    const { user } = show()
    ;(await screen.findByRole('button', { name: 'Confirmar Academia' })).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirmar Academia' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Para resolver' })).toHaveFocus())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Seguro' })).toBeEnabled())
    screen.getByRole('button', { name: 'Confirmar Seguro' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Para resolver' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Dinheiro' })).toHaveFocus())
  })

  it('o 2º clique de um clique duplo não confirma a fixa que subiu para o lugar', async () => {
    const both = [
      fixa({ rule_id: 4, description: 'Academia', date: TODAY }),
      fixa({ rule_id: 6, description: 'Seguro', date: TODAY }),
    ]
    vi.mocked(api.leftover.get)
      .mockResolvedValue(leftover({ items: [], pending_until_today: both.slice(1) }))
      .mockResolvedValueOnce(leftover({ items: [], pending_until_today: both }))
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Confirmar Academia' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirmar Academia' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Seguro' })).toBeEnabled())
    // O 2º clique do mesmo gesto chega com detail 2, no botão que subiu para o lugar do primeiro.
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Seguro' }), { detail: 2 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(4, { month: '2026-11' })
    // Controle: um clique novo, de propósito, confirma a de baixo.
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Seguro' }), { detail: 1 })
    await waitFor(() => expect(api.recurring.confirm).toHaveBeenLastCalledWith(6, { month: '2026-11' }))
  })

  it('Marcar como paga abre a fatura do cartão da linha, e não a do primeiro da lista', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [OVERDUE] }))
    vi.mocked(api.cards.list).mockResolvedValue([card({ id: 9, name: 'Inter' }), NUBANK])
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
    )
    const { user } = show()
    const [row] = await screen.findAllByRole('listitem')
    await user.click(await within(row).findByRole('button', { name: 'Marcar como paga' }))
    expect(await screen.findByRole('dialog', { name: 'Fatura Nubank' })).toBeInTheDocument()
  })

  it('sem o cartão carregado, a fatura vencida fica sem o Marcar como paga', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [OVERDUE] }))
    vi.mocked(api.cards.list).mockRejectedValue(new Error('fora do ar'))
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
    )
    show()
    const [row] = await screen.findAllByRole('listitem')
    expect(await within(row).findByText('venceu em 25/11, sem pagamento registrado')).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Marcar como paga' })).toBeNull()
  })

  it('tocar na fatura dos próximos dias abre a janela dessa fatura', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [PICPAY] }))
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 2, name: 'PicPay' })])
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ card_id: 2, shown_due_date: '2026-12-07' }))
    const { user } = show()
    const row = await screen.findByRole('button', { name: /Fatura do PicPay/ })
    expect(within(row).getByText('vence 07/12')).toBeInTheDocument()
    await user.click(row)
    expect(await screen.findByRole('dialog', { name: 'Fatura PicPay' })).toBeInTheDocument()
    expect(api.cards.invoice).toHaveBeenCalledWith(2, { month: '2026-11' })
  })

  // Sem o cartão do PicPay na lista (só o Nubank está carregado), a linha continua levando para Cartões.
  it.each([
    ['2026-12-06', 'vence 06/12 · o banco cobra em 07/12'],
    ['2026-12-07', 'vence 07/12'],
  ])(
    'fatura dos próximos 7 dias mostra a data impressa (%s), e o dia do banco só quando difere',
    async (shown, detail) => {
      vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [PICPAY] }))
      vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ shown_due_date: shown }))
      show()
      const link = await screen.findByRole('link', { name: /Fatura do PicPay/ })
      expect(link).toHaveAttribute('href', '/cartoes')
      expect(within(link).getByText(detail)).toBeInTheDocument()
      expect(plain(within(link).getByText(/R\$/).textContent)).toBe('R$ 300,00')
      expect(within(link).queryByRole('button')).toBeNull()
    },
  )

  it('enquanto a data impressa não chega, a linha é um esqueleto; se a chamada falha, fica o dia do banco', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [PICPAY] }))
    let fail: (reason: Error) => void = () => {}
    vi.mocked(api.cards.invoice).mockImplementation(() => new Promise<Invoice>((_, reject) => (fail = reject)))
    show()
    const [row] = await screen.findAllByRole('listitem')
    expect(row.querySelector('[data-slot="skeleton"]')).not.toBeNull()
    expect(within(row).queryByText(/PicPay/)).toBeNull()
    fail(new Error('fora do ar'))
    expect(await screen.findByText('o banco cobra em 07/12')).toBeInTheDocument()
    expect(screen.getByText('Fatura do PicPay')).toBeInTheDocument()
  })

  it('até 4 linhas, e o Ver mais abre o resto ali mesmo', async () => {
    const pending = [1, 2, 3, 4, 5, 6].map((id) => fixa({ rule_id: id, description: `Fixa ${id}`, date: TODAY }))
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [], pending_until_today: pending }))
    const { user } = show()
    await screen.findByText('Fixa 1')
    expect(rows('Para resolver')).toHaveLength(4)
    await user.click(screen.getByRole('button', { name: 'Ver mais 2' }))
    expect(rows('Para resolver')).toHaveLength(6)
    expect(screen.queryByRole('button', { name: /Ver mais/ })).toBeNull()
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

  it('na fatura paga por outra pessoa, o nome é Sua parte da fatura', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [{ ...PICPAY, paid_by_other: true }] }))
    show()
    expect(await screen.findByText('Sua parte da fatura do PicPay')).toBeInTheDocument()
  })

  it('sem nada para resolver nem lançado hoje, essas partes não aparecem', async () => {
    show()
    await screen.findByText('Hoje saíram')
    expect(screen.queryByRole('heading', { name: 'Para resolver' })).toBeNull()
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
