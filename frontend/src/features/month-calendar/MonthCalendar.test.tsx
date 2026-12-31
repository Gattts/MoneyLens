import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { occurrence } from '@/features/dashboard/test-data'
import { useConfirmFixa } from '@/features/recurring/useConfirmFixa'
import { card, entry, invoice } from '@/features/today/test-data'
import { api, ApiError } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { PendingOccurrence, Transaction } from '@/lib/types'
import { spokenText } from '@/test/spoken-text'

import { SPEND_MIX } from './calendar'
import { MonthCalendar } from './MonthCalendar'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      transactions: { ...original.api.transactions, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn(), pay: vi.fn() },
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

  it('com o olho fechado, todo dia com gasto tem o mesmo tom: o tom não mostra em que dia se gastou mais', async () => {
    setValuesHidden(true)
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, description: 'Almoço', date: '2026-12-14', amount_cents: 12_000 }),
      entry({ id: 2, description: 'Pão', date: '2026-12-15', amount_cents: 1_000 }),
    ])
    show()
    const tone = async (name: RegExp) => (await day(name)).querySelector('[data-spend]')!.getAttribute('data-spend')
    expect(await tone(/^14 de dezembro/)).toBe(await tone(/^15 de dezembro/))
    expect(await tone(/^14 de dezembro/)).not.toBe('0')
    expect(await tone(/^16 de dezembro/)).toBe('0')
    // A legenda acompanha: um tom só não diz "Mais gasto".
    expect(screen.queryByText('Mais gasto')).toBeNull()
    expect(screen.getByText('Com gastos')).toBeInTheDocument()
  })

  it('o olho abre e fecha com o calendário na tela: o tom, o nome do dia e a legenda acompanham', async () => {
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, date: '2026-12-14', amount_cents: 12_000 }),
      entry({ id: 2, date: '2026-12-15', amount_cents: 1_000 }),
    ])
    show()
    const spot = async (name: RegExp) => (await day(name)).querySelector<HTMLElement>('[data-spend]')!
    const tones = async () =>
      Promise.all(
        [/^14 de dezembro/, /^15 de dezembro/, /^16 de dezembro/].map(async (name) => (await spot(name)).dataset.spend),
      )
    // A amostra da legenda: o círculo antes do texto.
    const swatch = (text: string) => screen.getByText(text).querySelector<HTMLElement>('span')!.style.backgroundColor
    expect(await tones()).toEqual(['3', '1', '0'])
    act(() => setValuesHidden(true))
    // O tom do meio em todo dia com gasto, e a amostra da legenda no mesmo tom.
    expect(await tones()).toEqual(['2', '2', '0'])
    expect((await day(/^14 de dezembro/)).getAttribute('aria-label')).toBe('14 de dezembro: com gastos')
    expect(swatch('Com gastos')).toBe((await spot(/^14 de dezembro/)).style.backgroundColor)
    expect(screen.queryByText('Mais gasto')).toBeNull()
    act(() => setValuesHidden(false))
    expect(await tones()).toEqual(['3', '1', '0'])
    expect(plain((await day(/^14 de dezembro/)).getAttribute('aria-label'))).toBe('14 de dezembro: R$ 120,00 em gastos')
    expect(swatch('Mais gasto')).toBe((await spot(/^14 de dezembro/)).style.backgroundColor)
    expect(screen.queryByText('Com gastos')).toBeNull()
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

  it.each(['Alt', 'Control', 'Meta'])(
    'com o %s apertado, as setas e o End são do navegador: o foco fica no dia, e o evento não é barrado',
    async (modifier) => {
      show()
      const today = await day(/^30 de dezembro/)
      today.focus()
      for (const key of ['ArrowLeft', 'End']) {
        const event = new KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
          altKey: modifier === 'Alt',
          ctrlKey: modifier === 'Control',
          metaKey: modifier === 'Meta',
        })
        act(() => void today.dispatchEvent(event))
        expect(event.defaultPrevented, key).toBe(false)
        expect(document.activeElement, key).toBe(today)
      }
    },
  )

  it('o leitor de tela ouve qual dia está escolhido, e só ele', async () => {
    const { user } = show()
    await user.click(await day(/^3 de dezembro/))
    expect(screen.getByRole('button', { name: /^3 de dezembro, escolhido$/ })).toBeInTheDocument()
    await user.click(await day(/^30 de dezembro/))
    expect(screen.getByRole('button', { name: /^30 de dezembro, hoje, escolhido/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^3 de dezembro$/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /escolhido/ })).toHaveLength(1)
  })

  it('as setas andam sem dizer "escolhido": só o dia do painel o diz, até o Enter', async () => {
    const { user } = show()
    await day(/^30 de dezembro/)
    await user.tab()
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toHaveAccessibleName('23 de dezembro')
    expect(screen.getAllByRole('button', { name: /escolhido/ })).toEqual([
      screen.getByRole('button', { name: '30 de dezembro, hoje, escolhido' }),
    ])
    await user.keyboard('{Enter}')
    expect(document.activeElement).toHaveAccessibleName('23 de dezembro, escolhido')
    expect(screen.getByRole('button', { name: /^30 de dezembro/ })).toHaveAccessibleName('30 de dezembro, hoje')
  })

  it('em outro mês, nenhum dia diz "escolhido" até o toque, e depois só o tocado', async () => {
    const { user } = show({ month: '2026-11' })
    await day(/^3 de novembro/)
    expect(screen.queryAllByRole('button', { name: /escolhido/ })).toEqual([])
    await user.click(await day(/^3 de novembro/))
    expect(screen.getAllByRole('button', { name: /escolhido/ })).toEqual([
      screen.getByRole('button', { name: '3 de novembro, escolhido' }),
    ])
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
    // O salário não é conta: é entrada a receber (Q-41).
    expect((await day(/^31 de dezembro/)).getAttribute('aria-label')).toBe('31 de dezembro: 1 entrada a receber')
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

  it('o aporte a confirmar no painel do dia sai na cor do grupo, sem seta', async () => {
    const aporte = occurrence({
      rule_id: 9,
      description: 'Aporte',
      amount_cents: 30_000,
      date: '2026-12-30',
      bucket: 'savings',
    })
    show({ pending: [aporte] })
    await day(/^30 de dezembro/)
    const line = within(panel()).getByText('Aporte').closest('li')!
    expect(line.querySelector('.text-savings')).not.toBeNull()
    expect(line.textContent).not.toMatch(/[↑↓]/)
    expect(plain(line.textContent)).not.toMatch(/[-−]\s?R\$/)
    expect(spokenText(line)).not.toContain('saída')
  })

  it('a fatura de outra pessoa diz Sua parte da fatura do X no painel do dia', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([card({ id: 1, name: 'Nubank', paid_by_other: true })])
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({
        card_id: 1,
        month: '2026-12',
        due_date: '2026-12-30',
        shown_due_date: '2026-12-30',
        remaining_cents: 10_000,
      }),
    )
    show()
    await day(/^30 de dezembro/)
    expect(await within(panel()).findByText('Sua parte da fatura do Nubank')).toBeInTheDocument()
    expect(
      within(panel()).getByRole('button', { name: 'Marcar como paga a sua parte da fatura do Nubank' }),
    ).toHaveTextContent(/^Marcar como paga$/)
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
    await user.click(within(row).getByRole('button', { name: 'Marcar como paga a fatura do Nubank' }))
    expect(await screen.findByRole('dialog', { name: 'Fatura Nubank' })).toBeInTheDocument()
  })

  it('pelo teclado, pagar a fatura do painel e apertar Esc: a linha sumiu, e o foco vai ao título do dia', async () => {
    let paid = false
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
    const due = { card_id: 1, month: '2026-11', due_date: '2026-12-10', shown_due_date: '2026-12-10' }
    vi.mocked(api.cards.invoice).mockImplementation(() =>
      Promise.resolve(
        paid
          ? invoice({ ...due, status: 'paid', remaining_cents: 0 })
          : invoice({ ...due, status: 'overdue', remaining_cents: 50_000 }),
      ),
    )
    vi.mocked(api.cards.pay).mockImplementation(() => {
      paid = true
      return Promise.resolve(invoice({ ...due, status: 'paid', remaining_cents: 0 }))
    })
    const { user } = show()
    await user.click(await day(/^10 de dezembro/))
    const dayPanel = panel() // com a janela aberta, o resto da página sai da árvore de acessibilidade
    within(dayPanel)
      .getByRole('button', { name: /^Marcar como paga/ })
      .focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    await user.click(await within(dialog).findByRole('button', { name: 'Marcar como paga' }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar pagamento' }))
    await waitFor(() => expect(within(dayPanel).queryByText('Fatura do Nubank')).toBeNull())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(within(panel()).getByRole('heading', { level: 3 })).toHaveFocus())
  })

  it('fechar a janela do painel sem pagar devolve o foco ao Marcar como paga', async () => {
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
    await user.click(await day(/^10 de dezembro/))
    const pay = within(panel()).getByRole('button', { name: /^Marcar como paga/ })
    pay.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(pay).toHaveFocus())
  })

  it('no Safari, onde o toque não foca o botão, fechar a janela do painel sem pagar devolve o foco ao Marcar como paga', async () => {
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
    await user.click(await day(/^10 de dezembro/))
    const pay = within(panel()).getByRole('button', { name: /^Marcar como paga/ })
    // O fireEvent clica sem pôr o foco no botão, como o toque no Safari.
    fireEvent.click(pay)
    expect(document.activeElement).not.toBe(pay)
    await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(pay).toHaveFocus())
  })

  it('no Safari, onde o toque não foca o botão, pagar a fatura do painel e apertar Esc: a linha sumiu, e o foco vai ao título do dia', async () => {
    let paid = false
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
    const due = { card_id: 1, month: '2026-11', due_date: '2026-12-10', shown_due_date: '2026-12-10' }
    vi.mocked(api.cards.invoice).mockImplementation(() =>
      Promise.resolve(
        paid
          ? invoice({ ...due, status: 'paid', remaining_cents: 0 })
          : invoice({ ...due, status: 'overdue', remaining_cents: 50_000 }),
      ),
    )
    vi.mocked(api.cards.pay).mockImplementation(() => {
      paid = true
      return Promise.resolve(invoice({ ...due, status: 'paid', remaining_cents: 0 }))
    })
    const { user } = show()
    // O fireEvent toca sem pôr o foco, como no Safari: nem o dia nem o botão ficam com ele, e a janela guarda o body.
    fireEvent.click(await day(/^10 de dezembro/))
    const dayPanel = panel() // com a janela aberta, o resto da página sai da árvore de acessibilidade
    const pay = within(dayPanel).getByRole('button', { name: /^Marcar como paga/ })
    expect(document.activeElement).toBe(document.body)
    fireEvent.click(pay)
    expect(document.activeElement).not.toBe(pay)
    const dialog = await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    await user.click(await within(dialog).findByRole('button', { name: 'Marcar como paga' }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar pagamento' }))
    await waitFor(() => expect(within(dayPanel).queryByText('Fatura do Nubank')).toBeNull())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(within(panel()).getByRole('heading', { level: 3 })).toHaveFocus())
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
    // O aviso diz o erro da fatura, e não uma mensagem genérica.
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro no servidor.')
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

  it('o tom do dia segue o nível do gasto, e os pontos marcam a conta a vencer e a vencida', async () => {
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, date: '2026-12-14', amount_cents: 12_000 }),
      entry({ id: 2, date: '2026-12-15', amount_cents: 1_000 }),
    ])
    show({
      pending: [
        occurrence({ rule_id: 5, description: 'Internet', date: '2026-12-02' }),
        occurrence({ rule_id: 6, description: 'Seguro', date: '2026-12-31' }),
      ],
    })
    const tone = async (name: RegExp) =>
      (await day(name)).querySelector<HTMLElement>('[data-spend]')!.style.backgroundColor
    expect(await tone(/^14 de dezembro/)).toContain(`var(--expense) ${SPEND_MIX[2] * 100}%`)
    expect(await tone(/^15 de dezembro/)).toContain(`var(--expense) ${SPEND_MIX[0] * 100}%`)
    expect(await tone(/^16 de dezembro/)).toBe('')
    // Os pontos ficam escondidos do leitor de tela (o nome do dia já diz as contas); a forma diz qual é qual.
    const dots = async (name: RegExp) =>
      Array.from((await day(name)).querySelectorAll('[aria-hidden="true"] > [data-bill]'), (dot) =>
        dot.getAttribute('data-bill'),
      )
    expect(await dots(/^2 de dezembro/)).toEqual(['vencida'])
    expect(await dots(/^31 de dezembro/)).toEqual(['a-vencer'])
    expect(await dots(/^16 de dezembro/)).toEqual([])
  })

  it('a fixa e a fatura de hoje são contas a vencer, e não vencidas', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, due_date: TODAY, shown_due_date: TODAY, status: 'closed', remaining_cents: 50_000 }),
    )
    show({ pending: [occurrence({ rule_id: 5, description: 'Internet', date: TODAY })] })
    expect((await day(/^30 de dezembro/)).getAttribute('aria-label')).toBe(
      '30 de dezembro, hoje, escolhido: 2 contas a vencer',
    )
    const fatura = within(panel()).getByText('Fatura do Nubank').closest('li')!
    expect(within(fatura).getByText('vence 30/12')).toBeInTheDocument()
    const internet = within(panel()).getByText('Internet').closest('li')!
    expect(within(internet).getByText('a confirmar')).toBeInTheDocument()
  })

  it('a fixa atrasada confirma pelo painel com o dia que a pessoa escolheu', async () => {
    const { user } = show({ pending: [occurrence({ rule_id: 5, description: 'Internet', date: '2026-12-02' })] })
    await user.click(await day(/^2 de dezembro/))
    expect(within(panel()).queryByText('Nada neste dia.')).toBeNull()
    const internet = within(panel()).getByText('Internet').closest('li')!
    expect(spokenText(internet)).toContain('saída, R$ 45,90')
    await user.click(within(internet).getByRole('button', { name: 'Confirmar Internet' }))
    fireEvent.change(within(internet).getByLabelText('Dia em que o dinheiro saiu'), { target: { value: '2026-12-04' } })
    await user.click(within(internet).getByRole('button', { name: 'Confirmar Internet' }))
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(5, { month: '2026-12', date: '2026-12-04' })
  })

  it('a fatura do painel é uma saída, e Marcar como paga abre a janela no mês dela', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({
        card_id: 1,
        month: '2026-11',
        shown_due_date: '2026-12-10',
        status: 'overdue',
        remaining_cents: 50_000,
      }),
    )
    const { user } = show()
    await user.click(await day(/^10 de dezembro/))
    const row = within(panel()).getByText('Fatura do Nubank').closest('li')!
    expect(spokenText(row)).toContain('saída, R$ 500,00')
    await user.click(within(row).getByRole('button', { name: 'Marcar como paga a fatura do Nubank' }))
    // O Nubank das fixtures tem a fatura de outubro aberta; a do dia 10 é a de novembro.
    const dialog = await screen.findByRole('dialog', { name: 'Fatura Nubank' })
    expect(within(dialog).getByText('Fatura de novembro de 2026')).toBeInTheDocument()
  })

  it('a fatura paga em parte diz isso no painel', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
    vi.mocked(api.cards.invoice).mockResolvedValue(
      invoice({ card_id: 1, shown_due_date: '2026-12-10', status: 'partially_paid', remaining_cents: 20_000 }),
    )
    const { user } = show()
    await user.click(await day(/^10 de dezembro/))
    const row = within(panel()).getByText('Fatura do Nubank').closest('li')!
    expect(within(row).getByText('venceu em 10/12, paga em parte')).toBeInTheDocument()
  })

  it.each([
    ['os lançamentos', () => vi.mocked(api.transactions.list).mockRejectedValueOnce(new ApiError(500, 'Erro.'))],
    ['os cartões', () => vi.mocked(api.cards.list).mockRejectedValueOnce(new ApiError(500, 'Erro.'))],
  ])('se %s falham, Tentar de novo busca outra vez e o calendário aparece', async (_, fail) => {
    fail()
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await day(/^30 de dezembro/)).toBeInTheDocument()
  })

  it.each([
    ['os cartões', () => vi.mocked(api.cards.list).mockImplementation(() => new Promise(() => {}))],
    [
      'a fatura do mês',
      () => {
        vi.mocked(api.cards.list).mockResolvedValue([NUBANK])
        vi.mocked(api.cards.invoice).mockImplementation(() => new Promise(() => {}))
      },
    ],
  ])('enquanto espera %s, o calendário é o esqueleto, e não uma grade sem as contas', async (_, hold) => {
    hold()
    show()
    await waitFor(() => expect(api.transactions.list).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('grid')).toBeNull()
  })

  it('o cartão arquivado fica fora do calendário', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([NUBANK, card({ id: 3, name: 'Inter', archived: true })])
    vi.mocked(api.cards.invoice).mockImplementation((id: number) =>
      id === 3
        ? Promise.resolve(invoice({ card_id: 3, shown_due_date: '2026-12-31', due_date: '2026-12-31' }))
        : Promise.reject(new ApiError(404, 'Nenhuma fatura vence neste mês.')),
    )
    show()
    expect((await day(/^31 de dezembro/)).getAttribute('aria-label')).toBe('31 de dezembro')
    expect(api.cards.invoice).not.toHaveBeenCalledWith(3, expect.anything())
  })

  it('as setas e o Home não rolam a página', async () => {
    show()
    const today = await day(/^30 de dezembro/)
    expect(fireEvent.keyDown(today, { key: 'ArrowDown' })).toBe(false)
    expect(fireEvent.keyDown(today, { key: 'Home' })).toBe(false)
  })

  it('a conta a vencer e a vencida se distinguem pela forma, e não só pela cor', async () => {
    show({
      pending: [
        occurrence({ rule_id: 5, description: 'Internet', date: '2026-12-02' }),
        occurrence({ rule_id: 6, description: 'Seguro', date: '2026-12-31' }),
      ],
    })
    const coming = (await day(/^31 de dezembro/)).querySelector('[data-bill="a-vencer"]')!
    const late = (await day(/^2 de dezembro/)).querySelector('[data-bill="vencida"]')!
    // A conta a vencer é um anel vazado, sem fundo; a vencida, o ponto cheio na cor de saída.
    expect([...coming.classList].some((name) => name.startsWith('bg-'))).toBe(false)
    expect(coming.className).toMatch(/\bborder\b|\bborder-\[/)
    expect(late).toHaveClass('bg-expense')
    // A legenda repete as duas formas.
    expect(screen.getByText('A vencer').closest('li')!.querySelector('[data-bill="a-vencer"]')).not.toBeNull()
    expect(screen.getByText('Vencida').closest('li')!.querySelector('[data-bill="vencida"]')).not.toBeNull()
  })

  it('a legenda explica o ponto, o ponto vermelho e o tom', async () => {
    show()
    await day(/^30 de dezembro/)
    for (const text of ['A vencer', 'Vencida', 'Mais gasto']) expect(screen.getByText(text)).toBeInTheDocument()
  })
})
