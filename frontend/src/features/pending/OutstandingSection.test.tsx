import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { leftover, leftoverItem, monthSummary, occurrence, PICPAY } from '@/features/dashboard/test-data'
import { useConfirmFixa } from '@/features/recurring/useConfirmFixa'
import { card, invoice } from '@/features/today/test-data'
import { api } from '@/lib/api'
import type { Invoice, PendingFixa, Transaction } from '@/lib/types'
import { spokenText } from '@/test/spoken-text'

import { OutstandingSection } from './OutstandingSection'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      leftover: { get: vi.fn() },
      summary: { ...original.api.summary, month: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn(), pay: vi.fn() },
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

/** O bloco como o Resumo usa: um só `useConfirmFixa`, e o "Depois" faz o papel do calendário. */
function Harness() {
  const confirming = useConfirmFixa()
  const after = useRef<HTMLButtonElement>(null)
  return (
    <>
      <OutstandingSection today={TODAY} confirming={confirming} afterEmpty={after} />
      <button ref={after} type="button">
        Depois
      </button>
    </>
  )
}

/** O endereço de agora, para ver o `#pendencias` sair. */
function Address() {
  const { pathname, search, hash } = useLocation()
  return <output aria-label="Endereço">{pathname + search + hash}</output>
}

function show(path = '/financas') {
  const user = userEvent.setup({ advanceTimers: () => {} })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Harness />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { user }
}

const rows = (title: string) => within(screen.getByRole('list', { name: title })).getAllByRole('listitem')

describe('OutstandingSection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T12:00:00'))
    vi.mocked(api.leftover.get)
      .mockReset()
      .mockResolvedValue(leftover({ items: [] }))
    vi.mocked(api.summary.month)
      .mockReset()
      .mockImplementation((month: string) => Promise.resolve(monthSummary({ month })))
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([NUBANK])
    vi.mocked(api.cards.invoice).mockReset().mockResolvedValue(invoice())
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockResolvedValue({} as Transaction)
    // O jsdom não rola: o e2e do celular confere a rolagem de verdade.
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(() => vi.useRealTimers())

  it('vindo do Ver pendências da Hoje, quando as linhas chegam, o foco vai ao título, o bloco vem para a tela e o # sai', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [], pending_until_today: [fixa({})] }))
    show('/financas?mes=2026-11#pendencias')
    const title = await screen.findByRole('heading', { name: 'Pendências' })
    await waitFor(() => expect(title).toHaveFocus())
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0]).toBe(
      screen.getByRole('region', { name: 'Pendências' }),
    )
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(/^\/financas\?mes=2026-11$/),
    )
  })

  it('sem o #pendencias no endereço, o foco fica onde estava e a página não rola', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [], pending_until_today: [fixa({})] }))
    show()
    screen.getByRole('button', { name: 'Depois' }).focus()
    await screen.findByRole('button', { name: 'Confirmar Internet' })
    expect(screen.getByRole('button', { name: 'Depois' })).toHaveFocus()
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })

  it.each([
    ['sem pendência', () => vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [] }))],
    ['com erro', () => vi.mocked(api.leftover.get).mockRejectedValue(new Error('falhou'))],
  ])('com o #pendencias e %s, nada acontece', async (_, setup) => {
    setup()
    show('/financas#pendencias')
    screen.getByRole('button', { name: 'Depois' }).focus()
    await waitFor(() => expect(api.summary.month).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(api.leftover.get).toHaveBeenCalled())
    await act(async () => {}) // as respostas chegam, e o bloco decide
    expect(screen.getByRole('button', { name: 'Depois' })).toHaveFocus()
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })

  it('o aporte na Poupança sai na cor do grupo, sem seta, nas Pendências, fora do cartão e no cartão', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        items: [],
        pending_until_today: [fixa({ rule_id: 9, description: 'Aporte', amount_cents: -30_000 })],
      }),
    )
    vi.mocked(api.summary.month).mockImplementation((month: string) =>
      Promise.resolve(
        monthSummary({
          month,
          pending:
            month === '2026-11'
              ? [
                  occurrence({
                    rule_id: 9,
                    description: 'Aporte',
                    amount_cents: 30_000,
                    date: '2026-11-20',
                    bucket: 'savings',
                  }),
                  occurrence({
                    rule_id: 10,
                    description: 'Previdência',
                    amount_cents: 20_000,
                    date: '2026-11-28',
                    bucket: 'savings',
                    payment_method: 'credit_card',
                    card_id: 1,
                  }),
                ]
              : [],
        }),
      ),
    )
    show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    for (const name of ['Aporte', 'Previdência']) {
      const line = within(section).getByText(name).closest('li')!
      expect(line.querySelector('.text-savings'), name).not.toBeNull()
      expect(line.textContent, name).not.toMatch(/[↑↓]/)
      expect(plain(line.textContent), name).not.toMatch(/[-−]\s?R\$/)
      expect(spokenText(line), name).not.toContain('saída')
    }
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
    await user.click(await within(row).findByRole('button', { name: 'Marcar como paga a fatura do Nubank' }))
    expect(await screen.findByRole('dialog', { name: 'Fatura Nubank' })).toBeInTheDocument()
  })

  it('pelo teclado, pagar a fatura e apertar Esc: a linha sumiu, e o foco vai ao título Pendências', async () => {
    let paid = false
    vi.mocked(api.leftover.get).mockImplementation(() =>
      Promise.resolve(leftover({ items: paid ? [] : [OVERDUE], pending_until_today: [fixa({})] })),
    )
    vi.mocked(api.cards.invoice).mockImplementation(() =>
      Promise.resolve(
        paid
          ? invoice({ card_id: 1, status: 'paid', remaining_cents: 0 })
          : invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
      ),
    )
    vi.mocked(api.cards.pay).mockImplementation(() => {
      paid = true
      return Promise.resolve(invoice({ card_id: 1, status: 'paid', remaining_cents: 0 }))
    })
    const { user } = show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    ;(await within(section).findByRole('button', { name: /^Marcar como paga/ })).focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    await user.click(await within(dialog).findByRole('button', { name: 'Marcar como paga' }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar pagamento' }))
    await waitFor(() => expect(within(section).queryByText('Fatura do Nubank')).toBeNull())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Pendências' })).toHaveFocus())
  })

  it('no Safari, o toque não foca o botão: pagar, a linha some, e no Esc o foco vai ao título, e não ao body', async () => {
    let paid = false
    vi.mocked(api.leftover.get).mockImplementation(() =>
      Promise.resolve(leftover({ items: paid ? [] : [OVERDUE], pending_until_today: [fixa({})] })),
    )
    vi.mocked(api.cards.invoice).mockImplementation(() =>
      Promise.resolve(
        paid
          ? invoice({ card_id: 1, status: 'paid', remaining_cents: 0 })
          : invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
      ),
    )
    vi.mocked(api.cards.pay).mockImplementation(() => {
      paid = true
      return Promise.resolve(invoice({ card_id: 1, status: 'paid', remaining_cents: 0 }))
    })
    const { user } = show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    // O fireEvent clica sem pôr o foco no botão, como o toque no Safari: o foco fica no body.
    fireEvent.click(await within(section).findByRole('button', { name: /^Marcar como paga/ }))
    expect(document.activeElement).not.toBe(within(section).queryByRole('button', { name: /^Marcar como paga/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    await user.click(await within(dialog).findByRole('button', { name: 'Marcar como paga' }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar pagamento' }))
    await waitFor(() => expect(within(section).queryByText('Fatura do Nubank')).toBeNull())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Pendências' })).toHaveFocus())
  })

  it('fechar a janela sem pagar devolve o foco ao Marcar como paga', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [OVERDUE], pending_until_today: [fixa({})] }))
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
    )
    const { user } = show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    const pay = await within(section).findByRole('button', { name: /^Marcar como paga/ })
    pay.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(pay).toHaveFocus())
  })

  it.each([
    ['pelo teclado', 'teclado'],
    ['no Safari, onde o toque não foca o botão,', 'toque'],
  ])('%s pagar a próxima fatura e apertar Esc: a linha sumiu, e o foco vai ao título Pendências', async (_, how) => {
    let paid = false
    vi.mocked(api.leftover.get).mockImplementation(() =>
      Promise.resolve(leftover({ items: paid ? [] : [PICPAY], pending_until_today: [fixa({})] })),
    )
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 2, name: 'PicPay' })])
    vi.mocked(api.cards.invoice).mockImplementation(() =>
      Promise.resolve(
        paid
          ? invoice({ card_id: 2, status: 'paid', remaining_cents: 0 })
          : invoice({ card_id: 2, shown_due_date: '2026-12-07' }),
      ),
    )
    vi.mocked(api.cards.pay).mockImplementation(() => {
      paid = true
      return Promise.resolve(invoice({ card_id: 2, status: 'paid', remaining_cents: 0 }))
    })
    const { user } = show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    const pay = await within(section).findByRole('button', { name: 'Marcar como paga a fatura do PicPay' })
    if (how === 'teclado') {
      pay.focus()
      await user.keyboard('{Enter}')
    } else {
      // O fireEvent clica sem pôr o foco no botão, como o toque no Safari.
      fireEvent.click(pay)
      expect(document.activeElement).not.toBe(pay)
    }
    const dialog = await screen.findByRole('dialog', { name: 'Fatura PicPay' })
    await user.click(await within(dialog).findByRole('button', { name: 'Marcar como paga' }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar pagamento' }))
    await waitFor(() => expect(within(section).queryByText('Fatura do PicPay')).toBeNull())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Pendências' })).toHaveFocus())
  })

  it('fechar a janela da próxima fatura sem pagar devolve o foco ao Marcar como paga dela', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [PICPAY], pending_until_today: [fixa({})] }))
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 2, name: 'PicPay' })])
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ card_id: 2, shown_due_date: '2026-12-07' }))
    const { user } = show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    const pay = await within(section).findByRole('button', { name: 'Marcar como paga a fatura do PicPay' })
    pay.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('dialog', { name: 'Fatura PicPay' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(pay).toHaveFocus())
  })

  it.each([
    ['vencida', 'Marcar como paga a fatura do Nubank', 'Fatura Nubank'],
    ['dos próximos dias', 'Marcar como paga a fatura do PicPay', 'Fatura PicPay'],
  ])(
    'no Safari, onde o toque não foca o botão, fechar sem pagar a fatura %s devolve o foco ao Marcar como paga dela',
    async (which, name, title) => {
      const item = which === 'vencida' ? OVERDUE : PICPAY
      vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [item], pending_until_today: [fixa({})] }))
      vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 2, name: 'PicPay' })])
      vi.mocked(api.cards.invoice).mockResolvedValue(
        which === 'vencida'
          ? invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' })
          : invoice({ card_id: 2, shown_due_date: '2026-12-07' }),
      )
      const { user } = show()
      const section = await screen.findByRole('region', { name: 'Pendências' })
      const pay = await within(section).findByRole('button', { name })
      // O fireEvent clica sem pôr o foco no botão, como o toque no Safari: a janela guarda o body como quem a abriu.
      fireEvent.click(pay)
      expect(document.activeElement).not.toBe(pay)
      await screen.findByRole('dialog', { name: title })
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await waitFor(() => expect(pay).toHaveFocus())
    },
  )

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

  it('depois de confirmar pelo teclado, o foco vai para Pendências, e para o afterEmpty quando a lista acaba', async () => {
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
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Pendências' })).toHaveFocus())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Seguro' })).toBeEnabled())
    screen.getByRole('button', { name: 'Confirmar Seguro' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Pendências' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Depois' })).toHaveFocus())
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
    await user.click(await within(row).findByRole('button', { name: 'Marcar como paga a fatura do Nubank' }))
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
    expect(within(row).queryByRole('button', { name: /^Marcar como paga/ })).toBeNull()
  })

  it('a fatura dos próximos dias tem o mesmo "Marcar como paga" visível da vencida, e ele abre a janela dessa fatura', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [PICPAY] }))
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 2, name: 'PicPay' })])
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ card_id: 2, shown_due_date: '2026-12-07' }))
    const { user } = show()
    const pay = await screen.findByRole('button', { name: 'Marcar como paga a fatura do PicPay' })
    expect(pay).toHaveTextContent('Marcar como paga')
    const row = pay.closest('li')!
    expect(within(row).getByText('vence 07/12')).toBeInTheDocument()
    // Só o botão abre a janela: a linha não é mais um botão inteiro.
    expect(within(row).getAllByRole('button')).toEqual([pay])
    await user.click(pay)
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
    expect(rows('Pendências')).toHaveLength(4)
    await user.click(screen.getByRole('button', { name: 'Ver mais 2 pendências' }))
    expect(rows('Pendências')).toHaveLength(6)
    expect(screen.queryByRole('button', { name: /Ver mais/ })).toBeNull()
  })

  it('depois do Ver mais, o foco vai para a 1ª linha nova, e não cai no começo da página', async () => {
    const pending = [1, 2, 3, 4, 5, 6].map((id) => fixa({ rule_id: id, description: `Fixa ${id}`, date: TODAY }))
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [], pending_until_today: pending }))
    const { user } = show()
    const more = await screen.findByRole('button', { name: 'Ver mais 2 pendências' })
    more.focus()
    await user.keyboard('{Enter}')
    const fifth = screen.getByText('Fixa 5').closest('li')!
    await waitFor(() => expect(fifth).toHaveFocus())
    // Daí, o Tab segue para o Confirmar da própria linha.
    await user.tab()
    expect(within(fifth).getByRole('button', { name: 'Confirmar Fixa 5' })).toHaveFocus()
  })

  it.each([
    ['com o cartão carregado, ela tem o Marcar como paga', true],
    ['sem o cartão carregado, ela leva para Cartões', false],
  ])(
    'depois do Ver mais, a 1ª linha nova é uma fatura que ainda carrega: o foco vai ao esqueleto e fica na linha quando a data chega (%s)',
    async (_, withCard) => {
      const pending = [1, 2, 3, 4].map((id) => fixa({ rule_id: id, description: `Fixa ${id}`, date: TODAY }))
      vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [PICPAY], pending_until_today: pending }))
      if (withCard) vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 2, name: 'PicPay' })])
      let arrive: (value: Invoice) => void = () => {}
      vi.mocked(api.cards.invoice).mockImplementation(() => new Promise<Invoice>((resolve) => (arrive = resolve)))
      const { user } = show()
      const more = await screen.findByRole('button', { name: 'Ver mais 1 pendência' })
      more.focus()
      await user.keyboard('{Enter}')
      // A fatura escondida só busca a data impressa quando aparece: a 1ª linha nova entra como esqueleto.
      const fifth = rows('Pendências')[4]
      expect(fifth.querySelector('[data-slot="skeleton"]')).not.toBeNull()
      await waitFor(() => expect(fifth).toHaveFocus())
      // O leitor de tela diz o que é a linha focada enquanto ela carrega, e não um item de lista vazio.
      expect(fifth).toHaveTextContent('Carregando a fatura')
      await act(async () => arrive(invoice({ card_id: 2, shown_due_date: '2026-12-07' })))
      expect(await within(fifth).findByText('Fatura do PicPay')).toBeInTheDocument()
      // A linha é a mesma, e o foco fica nela. O navegador tira o foco de quem deixa de ser focável, e o jsdom não:
      // por isso, o tabindex também.
      expect(fifth).toHaveFocus()
      expect(fifth).toHaveAttribute('tabindex', '-1')
      await user.tab()
      expect(
        withCard
          ? within(fifth).getByRole('button', { name: 'Marcar como paga a fatura do PicPay' })
          : within(fifth).getByRole('link', { name: /Fatura do PicPay/ }),
      ).toHaveFocus()
    },
  )

  it('depois do Ver mais, quando a 1ª linha nova é uma fixa no cartão, o foco vai para ela', async () => {
    const pending = [1, 2, 3, 4].map((id) => fixa({ rule_id: id, description: `Fixa ${id}`, date: TODAY }))
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [], pending_until_today: pending }))
    vi.mocked(api.summary.month).mockImplementation((month: string) =>
      Promise.resolve(
        monthSummary({
          month,
          pending:
            month === '2026-11'
              ? [
                  occurrence({
                    rule_id: 7,
                    description: 'Streaming',
                    date: TODAY,
                    payment_method: 'credit_card',
                    card_id: 1,
                  }),
                ]
              : [],
        }),
      ),
    )
    const { user } = show()
    const more = await screen.findByRole('button', { name: 'Ver mais 1 pendência' })
    more.focus()
    await user.keyboard('{Enter}')
    const fifth = screen.getByText('Streaming').closest('li')!
    expect(rows('Pendências').indexOf(fifth)).toBe(4)
    await waitFor(() => expect(fifth).toHaveFocus())
  })

  it('depois do Ver mais, confirmar pelo teclado uma linha nova leva o foco ao título, e não de volta à 1ª linha nova', async () => {
    const pending = [1, 2, 3, 4, 5, 6].map((id) => fixa({ rule_id: id, description: `Fixa ${id}`, date: TODAY }))
    vi.mocked(api.leftover.get)
      .mockResolvedValue(leftover({ items: [], pending_until_today: pending.slice(0, 5) }))
      .mockResolvedValueOnce(leftover({ items: [], pending_until_today: pending }))
    const { user } = show()
    const more = await screen.findByRole('button', { name: 'Ver mais 2 pendências' })
    more.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByText('Fixa 5').closest('li')).toHaveFocus())
    screen.getByRole('button', { name: 'Confirmar Fixa 6' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirmar Fixa 6' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Pendências' })).toHaveFocus())
  })

  it('as linhas recebem o foco só por código: o Tab passa pelos botões e links delas, e nunca por uma linha', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({ items: [OVERDUE, PICPAY], pending_until_today: [fixa({})] }),
    )
    vi.mocked(api.summary.month).mockImplementation((month: string) =>
      Promise.resolve(
        monthSummary({
          month,
          pending:
            month === '2026-11'
              ? [
                  occurrence({
                    rule_id: 7,
                    description: 'Streaming',
                    date: TODAY,
                    payment_method: 'credit_card',
                    card_id: 1,
                  }),
                ]
              : [],
        }),
      ),
    )
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
    )
    const { user } = show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    // A fatura vencida, a fixa atrasada, a fixa no cartão e a próxima fatura sem o cartão (o link para Cartões).
    await within(section).findByRole('button', { name: 'Marcar como paga a fatura do Nubank' })
    await within(section).findByRole('link', { name: /Fatura do PicPay/ })
    expect(rows('Pendências')).toHaveLength(4)
    screen.getByRole('heading', { name: 'Pendências' }).focus()
    const stops: string[] = []
    for (let stop = 0; stop < 4; stop += 1) {
      await user.tab()
      stops.push(document.activeElement?.tagName ?? '')
    }
    expect(stops).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'A'])
  })

  it('com uma linha escondida, o Ver mais fala no singular', async () => {
    const pending = [1, 2, 3, 4, 5].map((id) => fixa({ rule_id: id, description: `Fixa ${id}`, date: TODAY }))
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [], pending_until_today: pending }))
    show()
    expect(await screen.findByRole('button', { name: 'Ver mais 1 pendência' })).toBeInTheDocument()
  })

  it('na fatura paga por outra pessoa, o nome é Sua parte da fatura', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [{ ...PICPAY, paid_by_other: true }] }))
    show()
    expect(await screen.findByText('Sua parte da fatura do PicPay')).toBeInTheDocument()
  })

  it('na próxima fatura paga por outra pessoa, o Marcar como paga diz "a sua parte da fatura"', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [{ ...PICPAY, paid_by_other: true }] }))
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 2, name: 'PicPay' })])
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ card_id: 2, shown_due_date: '2026-12-07' }))
    show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    const button = await within(section).findByRole('button', {
      name: 'Marcar como paga a sua parte da fatura do PicPay',
    })
    expect(button).toHaveTextContent(/^Marcar como paga$/)
    expect(within(button.closest('li')!).getByText('Sua parte da fatura do PicPay')).toBeInTheDocument()
  })

  it.each([
    [false, 'Marcar como paga a fatura do Nubank'],
    [true, 'Marcar como paga a sua parte da fatura do Nubank'],
  ])('o Marcar como paga diz de qual fatura é (paga por outra pessoa: %s)', async (paidByOther, name) => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [{ ...OVERDUE, paid_by_other: paidByOther }] }))
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, due_date: '2026-11-25', shown_due_date: '2026-11-25', status: 'overdue' }),
    )
    show()
    const section = await screen.findByRole('region', { name: 'Pendências' })
    const button = await within(section).findByRole('button', { name })
    expect(button).toHaveTextContent(/^Marcar como paga$/)
  })

  it('a fixa no cartão do mês anterior confirma num clique, sem perguntar o dia', async () => {
    const streaming = occurrence({
      rule_id: 7,
      description: 'Streaming',
      date: '2026-10-31',
      payment_method: 'credit_card',
      card_id: 1,
      payment_month: '2026-11',
    })
    vi.mocked(api.summary.month).mockImplementation((month: string) =>
      Promise.resolve(monthSummary({ month, pending: month === '2026-10' ? [streaming] : [] })),
    )
    const { user } = show()
    const region = await screen.findByRole('region', { name: 'Pendências' })
    expect(within(region).getByText('era para 31/10')).toBeInTheDocument()
    expect(plain(within(region).getByText(/R\$/).textContent)).toBe('R$ 45,90')
    await user.click(within(region).getByRole('button', { name: 'Confirmar Streaming' }))
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(7, { month: '2026-10' })
    expect(within(region).queryByLabelText(/Dia em que o dinheiro/)).toBeNull()
  })

  it('sem pendência, o bloco não aparece', async () => {
    show()
    await waitFor(() => expect(api.leftover.get).toHaveBeenCalled())
    await waitFor(() => expect(api.summary.month).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('region', { name: 'Pendências' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Pendências' })).not.toBeInTheDocument()
  })

  it('se o resumo do mês falha, as linhas do Vai sobrar aparecem mesmo assim', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({ items: [], pending_until_today: [fixa({ description: 'Aluguel' })] }),
    )
    vi.mocked(api.summary.month).mockRejectedValue(new Error('falhou'))
    show()
    expect(await screen.findByRole('button', { name: 'Confirmar Aluguel' })).toBeInTheDocument()
  })

  it('cada linha diz a direção do dinheiro: a fixa de saída, a de entrada e a no cartão', async () => {
    const streaming = occurrence({
      rule_id: 7,
      description: 'Streaming',
      date: '2026-11-29',
      payment_method: 'credit_card',
      card_id: 1,
      payment_month: '2026-12',
    })
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        items: [],
        pending_until_today: [fixa({}), fixa({ rule_id: 5, description: 'Salário', amount_cents: 300_000 })],
      }),
    )
    vi.mocked(api.summary.month).mockImplementation((month: string) =>
      Promise.resolve(monthSummary({ month, pending: month === '2026-11' ? [streaming] : [] })),
    )
    show()
    const region = await screen.findByRole('region', { name: 'Pendências' })
    const line = (name: string) => within(region).getByText(name).closest('li')!
    expect(spokenText(line('Internet'))).toContain('saída, R$ 99,90')
    expect(spokenText(line('Salário'))).toContain('entrada, R$ 3.000,00')
    expect(spokenText(line('Streaming'))).toContain('saída, R$ 45,90')
  })

  it.each([
    ['vencida', OVERDUE, { name: 'Marcar como paga a fatura do Nubank' }],
    ['dos próximos dias', { ...PICPAY, card_id: 1 }, { name: 'Marcar como paga a fatura do PicPay' }],
  ])('a fatura %s abre a janela no mês da linha, e não na fatura aberta do cartão', async (_, item, target) => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [item] }))
    vi.mocked(api.cards.invoice).mockResolvedValue(invoice({ card_id: 1, status: 'overdue' }))
    const { user } = show()
    await user.click(await screen.findByRole('button', target))
    // O Nubank das fixtures tem a fatura de outubro aberta; as duas linhas são da fatura de novembro.
    const dialog = await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    expect(within(dialog).getByText('Fatura de novembro de 2026')).toBeInTheDocument()
  })

  it('se a pessoa põe o foco em outro lugar antes de a lista nova chegar, o foco fica onde ela pôs', async () => {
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
    ;(await screen.findByRole('button', { name: 'Confirmar Academia' })).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(api.leftover.get).toHaveBeenCalledTimes(2))
    screen.getByRole('button', { name: 'Depois' }).focus()
    await act(async () => release())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Seguro' })).toBeEnabled())
    expect(screen.getByRole('button', { name: 'Depois' })).toHaveFocus()
  })

  it('o bloco espera também os resumos do mês, para a fixa no cartão não entrar depois das outras', async () => {
    const streaming = occurrence({ rule_id: 7, date: '2026-11-28', payment_method: 'credit_card', card_id: 1 })
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [], pending_until_today: [fixa({})] }))
    vi.mocked(api.summary.month).mockImplementation(async (month: string) => {
      await held
      return monthSummary({ month, pending: month === '2026-11' ? [streaming] : [] })
    })
    show()
    await waitFor(() => expect(api.leftover.get).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('region', { name: 'Pendências' })).toBeNull()
    await act(async () => release())
    const region = await screen.findByRole('region', { name: 'Pendências' })
    expect(within(region).getAllByRole('listitem')).toHaveLength(2)
  })

  it('com erro no Vai sobrar, Tentar de novo busca outra vez', async () => {
    vi.mocked(api.leftover.get)
      .mockRejectedValueOnce(new Error('falhou'))
      .mockResolvedValue(leftover({ items: [], pending_until_today: [fixa({})] }))
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Não deu para carregar as pendências. Tentar de novo' }))
    expect(api.leftover.get).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole('button', { name: 'Confirmar Internet' })).toBeInTheDocument()
  })
})
