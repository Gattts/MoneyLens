import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MonthPill } from '@/components/layout/MonthPill'
import { api, ApiError } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Card, Invoice, MonthSummary, Transaction } from '@/lib/types'

import { forecast } from '../forecast/test-data'
import { entry } from '../today/test-data'
import { addMonths, currentMonth, formatDayMonth, formatMonthLabel, todayIso } from '@/lib/dates'
import { expectNoMaskSpoken } from '@/test/spoken-text'

import { DashboardPage } from './DashboardPage'
import { leftover, occurrence, withoutBalance } from './test-data'

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      summary: { ...original.api.summary, month: vi.fn() },
      leftover: { get: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
      invoices: { ...original.api.invoices, list: vi.fn() },
      forecast: { month: vi.fn(), models: vi.fn() },
      recurring: { ...original.api.recurring, confirm: vi.fn() },
      transactions: { ...original.api.transactions, list: vi.fn() },
      alerts: { ...original.api.alerts, list: vi.fn() },
      notices: { ...original.api.notices, list: vi.fn() },
    },
  }
})

const FLOW = { realized_cents: 0, pending_cents: 0, total_cents: 0 }
const SUMMARY: MonthSummary = {
  month: '2026-08',
  income: FLOW,
  needs: FLOW,
  wants: FLOW,
  savings: FLOW,
  balance_cents: 0,
  realized_balance_cents: 0,
  budget: [],
  thermometer: { status: 'no_data', spending_pct: null, limit_pct: 80 },
  by_category: [],
  pending: [],
  deferred: [],
}
const CARD: Card = {
  id: 7,
  name: 'Roxinho',
  limit_cents: 500_000,
  closing_day: 5,
  due_day: 12,
  archived: false,
  paid_by_other: false,
  has_invoice_password: false,
  used_cents: 120_000,
  available_cents: 380_000,
  check_dates: false,
  rule: { due_day: 12, due_offset: 0, due_shift: 'next', closing_day: 5, closing_gap: null, gap_from: null },
  rule_learned: false,
  new_rule_hits: null,
  current_invoice: {
    month: '2026-10',
    closing_date: '2026-10-05',
    closing_source: 'predicted',
    due_date: '2026-10-12',
    shown_due_date: '2026-10-12',
    due_source: 'predicted',
    can_edit_closing: true,
    can_edit_due: true,
    total_cents: 99_900,
    status: 'open',
    paid_cents: 0,
    remaining_cents: 99_900,
    paid_on: null,
  },
}
// Fecha no dia 5 e vence no dia 12: a fatura que vence em agosto é a que fecha em agosto.
const AUGUST_DUE: Invoice = {
  card_id: 7,
  month: '2026-08',
  closing_date: '2026-08-05',
  closing_source: 'predicted',
  due_date: '2026-08-12',
  shown_due_date: '2026-08-12',
  due_source: 'printed',
  can_edit_closing: false,
  can_edit_due: false,
  also_due: [],
  period_start: '2026-07-05',
  period_end: '2026-08-04',
  total_cents: 45_678,
  status: 'paid',
  paid_cents: 45_678,
  remaining_cents: 0,
  paid_on: '2026-08-10',
  transactions: [],
  payments: [],
  neighbors: [],
}

// Por padrão, sem saldo informado: o 4º número fica como "Resultado do mês". A previsão responde em todos os testes:
// sem resposta, a consulta devolveria undefined e o TanStack Query reclamaria no stderr.
beforeEach(() => {
  vi.mocked(api.leftover.get).mockReset().mockResolvedValue(withoutBalance())
  vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
  // O calendário do mês busca os lançamentos do mês.
  vi.mocked(api.transactions.list).mockReset().mockResolvedValue([])
  // A caixa rosa dos avisos do sino, depois das Pendências, começa vazia.
  vi.mocked(api.alerts.list).mockReset().mockResolvedValue({ unread: 0, items: [] })
  vi.mocked(api.notices.list).mockReset().mockResolvedValue({ unread: 0, items: [] })
})

function renderAt(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        {/* A pílula do mês mora na barra do topo; aqui ela troca o ?mes= como no app. */}
        <MonthPill />
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function cardsSection() {
  const title = await screen.findByText('Cartões', { selector: '[data-slot="card-title"]' })
  return title.closest<HTMLElement>('[data-slot="card"]')!
}

describe('DashboardPage, card de cartões', () => {
  beforeEach(() => {
    vi.mocked(api.summary.month).mockReset().mockResolvedValue(SUMMARY)
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([CARD])
    vi.mocked(api.cards.invoice).mockReset().mockResolvedValue(AUGUST_DUE)
    vi.mocked(api.invoices.list).mockReset().mockResolvedValue({ imports: [], standby_count: 0, standby_cents: 0 })
  })

  it('a página se chama Resumo e não tem seletor de mês próprio (ele mora na barra do topo)', async () => {
    renderAt('/financas?mes=2026-08')
    expect(await screen.findByRole('heading', { level: 1, name: 'Resumo' })).toBeInTheDocument()
    expect(screen.getAllByRole('group', { name: 'Escolher mês' })).toHaveLength(1)
  })

  it('mostra a fatura que vence no mês filtrado', async () => {
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText('R$ 456,78')).toBeInTheDocument()
    expect(within(section).getByText('Paga em 10/08')).toBeInTheDocument()
    expect(within(section).getByText(/Vence em 12\/08\/2026/)).toBeInTheDocument()
  })

  it('pede ao backend a fatura que vence no mês', async () => {
    renderAt('/financas?mes=2026-08')
    await cardsSection()
    await vi.waitFor(() => expect(api.cards.invoice).toHaveBeenCalledWith(7, { paidIn: '2026-08' }))
  })

  it('mostra de onde vem cada data', async () => {
    const open: Invoice = {
      ...AUGUST_DUE,
      status: 'open',
      paid_cents: 0,
      remaining_cents: 45_678,
      paid_on: null,
      due_source: 'typed',
    }
    vi.mocked(api.cards.invoice).mockResolvedValue(open)
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(
      await within(section).findByText(/^Fecha em 05\/08\/2026 \(previsto\) · vence em 12\/08\/2026 \(conferido\)/),
    ).toBeInTheDocument()
  })

  it('lembra de conferir as datas no mês atual', async () => {
    const month = currentMonth()
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, check_dates: true }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month })
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    expect(await within(section).findByText('Confira as datas no app do banco')).toBeInTheDocument()
  })

  it('anuncia a regra aprendida', async () => {
    const month = currentMonth()
    const rule = {
      due_day: 13,
      due_offset: 0,
      due_shift: 'next',
      closing_day: 6,
      closing_gap: null,
      gap_from: null,
    } as const
    vi.mocked(api.cards.list).mockResolvedValue([
      { ...CARD, name: 'Inter', rule, rule_learned: true, new_rule_hits: 3 },
    ])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month })
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    expect(
      await within(section).findByText(
        'O Inter agora fecha dia 6 e vence dia 13 (ou no dia útil seguinte). Acertou as 3 últimas faturas.',
      ),
    ).toBeInTheDocument()
  })

  it('avisa quando nenhuma fatura vence no mês', async () => {
    vi.mocked(api.cards.invoice).mockRejectedValue(
      new ApiError(404, 'Nenhuma fatura deste cartão vence neste mês.', {}, 'not_found'),
    )
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText('Nenhuma fatura deste cartão vence neste mês.')).toBeInTheDocument()
    expect(within(section).queryByText(/Tentar de novo/)).not.toBeInTheDocument()
  })

  it('no mês atual, mostra também a fatura aberta quando ela é outra', async () => {
    const month = currentMonth()
    const open = {
      ...CARD.current_invoice,
      month,
      closing_date: `${month}-29`,
      due_date: `${addMonths(month, 1)}-05`,
      total_cents: 99_900,
    }
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, closing_day: 29, due_day: 5, current_invoice: open }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month: addMonths(month, -1) })
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    const line = await within(section).findByText(/Aberta agora/)
    expect(plain(line.textContent)).toBe(
      `Aberta agora: R$ 999,00 · fecha 29/${month.slice(5)} (previsto) · vence 05/${addMonths(month, 1).slice(5)} (previsto)`,
    )
  })

  it('fatura com crédito maior que as compras mostra o crédito, sem "-R$", na que vence e na aberta', async () => {
    const month = currentMonth()
    const open = {
      ...CARD.current_invoice,
      month,
      closing_date: `${month}-29`,
      due_date: `${addMonths(month, 1)}-05`,
      total_cents: -2_000,
    }
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, closing_day: 29, due_day: 5, current_invoice: open }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month: addMonths(month, -1), total_cents: -5_000 })
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    expect(await within(section).findByText('crédito de R$ 50,00')).toBeInTheDocument()
    const line = await within(section).findByText(/Aberta agora/)
    expect(plain(line.textContent)).toMatch(/^Aberta agora: crédito de R\$ 20,00 · /)
    expect(section.textContent).not.toMatch(/-\s?R\$/)
  })

  it('com crédito sobrando no cartão, a barra do limite fica em 0%, e não negativa', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, used_cents: -16_500, available_cents: 516_500 }])
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    const bar = await within(section).findByRole('progressbar', { name: 'Limite usado' })
    expect(bar).toHaveAttribute('aria-valuenow', '0')
    expect(section.textContent).not.toMatch(/-\s?\d+(,\d+)?%/)
  })

  it('a fatura aberta antecipada mostra o antecipado', async () => {
    const month = currentMonth()
    const open = {
      ...CARD.current_invoice,
      month,
      closing_date: `${month}-29`,
      due_date: `${addMonths(month, 1)}-05`,
      total_cents: 40_000,
      paid_cents: 40_000,
      remaining_cents: 0,
    }
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, closing_day: 29, due_day: 5, current_invoice: open }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month: addMonths(month, -1) })
    renderAt(`/?mes=${month}`)
    const line = await within(await cardsSection()).findByText(/Aberta agora/)
    expect(plain(line.textContent)).toBe(
      `Aberta agora: R$ 400,00 · antecipado R$ 400,00 · fecha 29/${month.slice(5)} (previsto) · vence 05/${addMonths(month, 1).slice(5)} (previsto)`,
    )
  })

  it('sem a linha extra quando a fatura que vence no mês já é a aberta', async () => {
    const month = currentMonth()
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, current_invoice: { ...CARD.current_invoice, month } }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month })
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    expect(await within(section).findByText('R$ 456,78')).toBeInTheDocument()
    expect(within(section).queryByText(/Aberta agora/)).not.toBeInTheDocument()
  })

  it('fatura aberta mostra o fechamento e o vencimento', async () => {
    const open: Invoice = { ...AUGUST_DUE, status: 'open', paid_cents: 0, remaining_cents: 45_678, paid_on: null }
    vi.mocked(api.cards.invoice).mockResolvedValue(open)
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(
      await within(section).findByText(
        /^Fecha em 05\/08\/2026 \(previsto\) · vence em 12\/08\/2026 \(fatura importada\)/,
      ),
    ).toBeInTheDocument()
  })

  it('fatura paga mostra só o vencimento', async () => {
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText(/^Vence em 12\/08\/2026/)).toBeInTheDocument()
    expect(within(section).queryByText(/Fecha em/)).not.toBeInTheDocument()
  })

  it('em outro mês, não mostra a fatura aberta agora', async () => {
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText('R$ 456,78')).toBeInTheDocument()
    expect(within(section).queryByText(/Aberta agora/)).not.toBeInTheDocument()
    expect(within(section).queryByText('R$ 999,00')).not.toBeInTheDocument()
  })

  it('Conferir datas abre o formulário da fatura que vence no mês', async () => {
    const open: Invoice = { ...AUGUST_DUE, status: 'open', can_edit_closing: true, can_edit_due: true }
    vi.mocked(api.cards.invoice).mockResolvedValue(open)
    const user = userEvent.setup()
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    await user.click(await within(section).findByRole('button', { name: /^Conferir datas/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Conferir datas' })
    expect(within(dialog).getByLabelText('Vencimento')).toHaveValue('2026-08-12')
    expect(within(dialog).getByLabelText('Melhor dia de compra (fechamento)')).toHaveValue('2026-08-05')
  })

  it('a fatura aberta agora também tem Conferir datas', async () => {
    const month = currentMonth()
    const due = `${addMonths(month, 1)}-05`
    const open = { ...CARD.current_invoice, month, closing_date: `${month}-29`, due_date: due, shown_due_date: due }
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, current_invoice: open }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month: addMonths(month, -1) })
    const user = userEvent.setup()
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    await within(section).findByText(/Aberta agora/)
    const buttons = within(section).getAllByRole('button', { name: /^Conferir datas/ })
    expect(buttons).toHaveLength(1)
    await user.click(buttons[0])
    const dialog = await screen.findByRole('dialog', { name: 'Conferir datas' })
    expect(within(dialog).getByLabelText('Vencimento')).toHaveValue(`${addMonths(month, 1)}-05`)
  })

  it('avisa quando outra fatura vence no mesmo mês', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, also_due: ['2026-07'] })
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText('Também vence neste mês a fatura de julho de 2026.')).toBeInTheDocument()
  })

  it('sem data para conferir, sem o botão', async () => {
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText('R$ 456,78')).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: /Conferir datas/ })).not.toBeInTheDocument()
  })

  it('o limite usado continua sendo o de hoje', async () => {
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText(/disponível R\$ 3\.800,00/)).toBeInTheDocument()
  })

  it('com a fatura acima do limite, diz quanto passou, sem "disponível -R$"', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, used_cents: 550_000, available_cents: -50_000 }])
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText(/passou R\$ 500,00 do limite/)).toBeInTheDocument()
    expect(section.textContent).not.toMatch(/disponível|-\s?R\$/)
  })

  it('sem limite cadastrado, só o usado: nada de "passou" nem "disponível"', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([
      { ...CARD, limit_cents: 0, used_cents: 12_000, available_cents: -12_000 },
    ])
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText(/R\$ 120,00 usados/)).toBeInTheDocument()
    expect(section.textContent).not.toMatch(/passou|disponível|-\s?R\$/)
  })

  it('ao trocar de mês, a fatura do mês anterior (ainda na tela) não oferece Conferir datas', async () => {
    vi.mocked(api.cards.invoice)
      .mockResolvedValueOnce({ ...AUGUST_DUE, can_edit_due: true, also_due: ['2026-07'] })
      .mockReturnValue(new Promise<Invoice>(() => {}))
    const user = userEvent.setup()
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByRole('button', { name: /^Conferir datas/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Próximo mês' }))
    expect(within(section).getAllByText(/R\$/).length).toBeGreaterThan(0)
    expect(within(section).queryByRole('button', { name: /^Conferir datas/ })).not.toBeInTheDocument()
    expect(within(section).queryByText(/Também vence neste mês/)).not.toBeInTheDocument()
  })

  it('um erro que não é 404 oferece tentar de novo, e não diz que nada vence', async () => {
    vi.mocked(api.cards.invoice).mockRejectedValue(new ApiError(500, 'Erro no servidor.', {}, 'server_error'))
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    expect(await within(section).findByText(/Tentar de novo/)).toBeInTheDocument()
    expect(within(section).queryByText('Nenhuma fatura deste cartão vence neste mês.')).not.toBeInTheDocument()
  })

  it('o lembrete e o anúncio da regra aparecem só no mês atual', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, check_dates: true, rule_learned: true, new_rule_hits: 1 }])
    renderAt(`/?mes=${addMonths(currentMonth(), -2)}`)
    const section = await cardsSection()
    expect(await within(section).findByText('Roxinho')).toBeInTheDocument()
    expect(within(section).queryByText('Confira as datas no app do banco')).not.toBeInTheDocument()
    expect(within(section).queryByText(/Acertou/)).not.toBeInTheDocument()
  })

  it('com um acerto, o anúncio diz "Acertou a última fatura."', async () => {
    const month = currentMonth()
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, rule_learned: true, new_rule_hits: 1 }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month })
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    expect(await within(section).findByText(/Acertou a última fatura\.$/)).toBeInTheDocument()
  })

  it('no mês atual sem fatura vencendo, ainda mostra a aberta agora', async () => {
    const month = currentMonth()
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, current_invoice: { ...CARD.current_invoice, month } }])
    vi.mocked(api.cards.invoice).mockRejectedValue(
      new ApiError(404, 'Nenhuma fatura deste cartão vence neste mês.', {}, 'not_found'),
    )
    renderAt(`/?mes=${month}`)
    const section = await cardsSection()
    expect(await within(section).findByText('Nenhuma fatura deste cartão vence neste mês.')).toBeInTheDocument()
    expect(within(section).getByText(/Aberta agora/)).toBeInTheDocument()
  })

  it('a fechada que ainda vai vencer tem Conferir datas só com o vencimento', async () => {
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, can_edit_due: true })
    const user = userEvent.setup()
    renderAt('/financas?mes=2026-08')
    const section = await cardsSection()
    await user.click(await within(section).findByRole('button', { name: /^Conferir datas/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Conferir datas' })
    expect(within(dialog).getByLabelText('Vencimento')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Melhor dia de compra (fechamento)')).not.toBeInTheDocument()
  })
})

describe('DashboardPage, para onde foi o dinheiro', () => {
  beforeEach(() => {
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
    vi.mocked(api.invoices.list).mockReset().mockResolvedValue({ imports: [], standby_count: 0, standby_cents: 0 })
  })

  it('mostra todas as categorias com gasto, não só as 8 maiores', async () => {
    const by_category = Array.from({ length: 11 }, (_, index) => ({
      category_id: index + 1,
      name: `Categoria ${index + 1}`,
      icon: '',
      total_cents: (12 - index) * 1_000,
    }))
    vi.mocked(api.summary.month)
      .mockReset()
      .mockResolvedValue({ ...SUMMARY, by_category })
    renderAt('/financas?mes=2026-08')
    const title = await screen.findByText('Para onde foi o dinheiro', { selector: '[data-slot="card-title"]' })
    const section = title.closest<HTMLElement>('[data-slot="card"]')!
    expect(await within(section).findByText('Categoria 11')).toBeInTheDocument()
    expect(within(section).getAllByText(/^Categoria \d+$/)).toHaveLength(11)
  })
})

describe('DashboardPage, quanto vai sobrar', () => {
  beforeEach(() => {
    vi.mocked(api.summary.month)
      .mockReset()
      .mockResolvedValue({ ...SUMMARY, balance_cents: 123_400, realized_balance_cents: 50_000 })
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
    vi.mocked(api.invoices.list).mockReset().mockResolvedValue({ imports: [], standby_count: 0, standby_cents: 0 })
  })

  /** O chip do alto do Resumo que começa com `text`. */
  async function chip(text: RegExp) {
    const found = await screen.findByText(text, { selector: '[data-slot="chip"]' })
    return found
  }

  it('a frase do título repete o 4º número do resumo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T12:00:00'))
    try {
      vi.mocked(api.summary.month).mockResolvedValue({ ...SUMMARY, month: '2026-11', balance_cents: 184_000 })
      renderAt('/financas?mes=2026-11')
      expect(screen.getByRole('heading', { level: 1, name: 'Resumo' })).toBeInTheDocument()
      expect(await screen.findByText(/^Sobraram/)).toHaveTextContent('Sobraram ↑ R$ 1.840,00 em novembro.')
    } finally {
      vi.useRealTimers()
    }
  })

  it('se o resumo falha, o título fica simples, sem o esqueleto da frase pulsando ao lado do erro', async () => {
    vi.mocked(api.summary.month).mockRejectedValue(new Error('Sem conexão com o servidor.'))
    renderAt('/financas?mes=2026-11')
    expect(await screen.findByText('Sem conexão com o servidor.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Resumo' })).toBeInTheDocument()
    expect(document.querySelector('header .animate-pulse')).toBeNull()
  })

  it('com saldo, a frase diz quanto sobra e o chip mostra o Resultado do mês', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ end_cents: 5_000, first_negative: null }))
    renderAt(`/?mes=${currentMonth()}`)
    expect(plain((await chip(/^Resultado do mês/)).textContent)).toBe('Resultado do mês: entrada, ↑ R$ 1.234,00')
    const header = document.querySelector('header')!
    expect(plain(within(header).getByText(/^Vai sobrar/).textContent)).toMatch(
      /^Vai sobrar ↑ R\$ 50,00 até \d\d\/\d\d\.$/,
    )
  })

  it('fim negativo: a frase diz quanto falta, em vermelho', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover())
    renderAt(`/?mes=${currentMonth()}`)
    await chip(/^Resultado do mês/)
    const sentence = within(document.querySelector('header')!).getByText(/^Vai faltar/)
    expect(within(sentence).getByText('R$ 150,00').parentElement).toHaveClass('text-expense')
  })

  it('negativo no meio do caminho: o chip Fica negativo em DD/MM sai na cor de saída', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ end_cents: 5_000 }))
    renderAt(`/?mes=${currentMonth()}`)
    expect(await chip(/^Fica negativo em 10\/12$/)).toHaveClass('text-expense')
  })

  it('saldo de hoje negativo: o chip Já está negativo', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ today_cents: -2_000, end_cents: -2_000 }))
    renderAt(`/?mes=${currentMonth()}`)
    expect(await chip(/^Já está negativo$/)).toHaveClass('text-expense')
  })

  it.each([
    ['sem saldo', () => vi.mocked(api.leftover.get).mockResolvedValue(withoutBalance()), currentMonth()],
    ['com erro', () => vi.mocked(api.leftover.get).mockRejectedValue(new Error('falhou')), currentMonth()],
    ['em outro mês', () => vi.mocked(api.leftover.get).mockResolvedValue(leftover()), '2026-08'],
  ])('%s, o chip mostra o Realizado até agora', async (_, arrange, month) => {
    arrange()
    renderAt(`/?mes=${month}`)
    expect(plain((await chip(/^Realizado até agora/)).textContent)).toBe('Realizado até agora: entrada, ↑ R$ 500,00')
  })

  it('no mês atual, a frase e os chips esperam o "Vai sobrar", e os quatro chips entram juntos', async () => {
    let release!: (value: Awaited<ReturnType<typeof api.leftover.get>>) => void
    vi.mocked(api.leftover.get).mockReturnValue(new Promise((done) => (release = done)))
    renderAt(`/?mes=${currentMonth()}`)
    // O resumo do mês já chegou (o Orçamento é dele), e o "Vai sobrar" ainda não.
    await screen.findByText('Orçamento do mês')
    expect(document.querySelectorAll('[data-slot="chip"]')).toHaveLength(0)
    expect(screen.queryByText(/^Vai (sobrar|faltar)/)).not.toBeInTheDocument()
    expect(document.querySelector('header .animate-pulse')).not.toBeNull()
    // O lugar dos chips fica guardado, para a fileira não empurrar a página quando chegar; o leitor de tela não o ouve.
    const placeholders = document.querySelectorAll('header [data-slot="chip-skeleton"]')
    expect(placeholders).toHaveLength(4)
    expect(placeholders[0].closest('[aria-hidden="true"]')).not.toBeNull()

    release(leftover({ end_cents: 5_000, first_negative: null }))
    expect(await chip(/^Resultado do mês/)).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="chip"]')).toHaveLength(4)
    expect(document.querySelector('header [data-slot="chip-skeleton"]')).toBeNull()
    expect(document.querySelector('header .animate-pulse')).toBeNull()
  })

  it('se o "Vai sobrar" falha, fica o Realizado até agora no chip, e a frase não pulsa', async () => {
    vi.mocked(api.leftover.get).mockRejectedValue(new Error('falhou'))
    renderAt(`/?mes=${currentMonth()}`)
    expect(await chip(/^Realizado até agora/)).toBeInTheDocument()
    expect(document.querySelector('header .animate-pulse')).toBeNull()
  })

  it('os chips dizem quanto do valor ainda é previsto, com "dos quais" para não parecer uma soma', async () => {
    vi.mocked(api.summary.month).mockResolvedValue({
      ...SUMMARY,
      income: { realized_cents: 500_000, pending_cents: 0, total_cents: 500_000 },
      needs: { realized_cents: 10_000, pending_cents: 30_000, total_cents: 40_000 },
      wants: { realized_cents: 2_000, pending_cents: 0, total_cents: 2_000 },
      savings: { realized_cents: 0, pending_cents: 20_000, total_cents: 20_000 },
    })
    renderAt('/financas?mes=2026-08')
    expect(plain((await chip(/^Receitas/)).textContent)).toBe('Receitas ↑ R$ 5.000,00')
    expect(plain((await chip(/^Gastos/)).textContent)).toBe('Gastos ↓ R$ 420,00, dos quais R$ 300,00 previstos')
    expect(plain((await chip(/^Poupança/)).textContent)).toBe('Poupança R$ 200,00, dos quais R$ 200,00 previstos')
  })

  it('o previsto das Receitas aparece, e o dos Gastos soma necessidades e desejos', async () => {
    vi.mocked(api.summary.month).mockResolvedValue({
      ...SUMMARY,
      income: { realized_cents: 400_000, pending_cents: 100_000, total_cents: 500_000 },
      needs: { realized_cents: 10_000, pending_cents: 30_000, total_cents: 40_000 },
      wants: { realized_cents: 0, pending_cents: 5_000, total_cents: 5_000 },
    })
    renderAt('/financas?mes=2026-08')
    expect(plain((await chip(/^Receitas/)).textContent)).toBe('Receitas ↑ R$ 5.000,00, dos quais R$ 1.000,00 previstos')
    expect(plain((await chip(/^Gastos/)).textContent)).toBe('Gastos ↓ R$ 450,00, dos quais R$ 350,00 previstos')
  })

  it('na troca de mês, os chips somem até o resumo do mês novo chegar', async () => {
    vi.mocked(api.summary.month)
      .mockReset()
      .mockResolvedValueOnce({
        ...SUMMARY,
        income: { realized_cents: 500_000, pending_cents: 0, total_cents: 500_000 },
      })
      .mockReturnValue(new Promise<MonthSummary>(() => {}))
    const user = userEvent.setup()
    renderAt('/financas?mes=2026-08')
    expect(plain((await chip(/^Receitas/)).textContent)).toBe('Receitas ↑ R$ 5.000,00')
    await user.click(screen.getByRole('button', { name: 'Próximo mês' }))
    await waitFor(() => expect(screen.queryByText(/^Receitas/, { selector: '[data-slot="chip"]' })).toBeNull())
  })

  it('quando o Confirmar tira a última pendência, o foco vai para o dia de hoje no calendário', async () => {
    const academia = { rule_id: 4, description: 'Academia', date: todayIso(), amount_cents: -9_000 }
    // A lista esvazia só depois da confirmação (o Resumo busca o "Vai sobrar" mais de uma vez ao abrir).
    let confirmed = false
    vi.mocked(api.leftover.get).mockImplementation(async () =>
      leftover({ items: [], pending_until_today: confirmed ? [] : [academia] }),
    )
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockImplementation(async () => {
        confirmed = true
        return {} as Transaction
      })
    const user = userEvent.setup()
    renderAt(`/?mes=${currentMonth()}`)
    const outstanding = await screen.findByRole('region', { name: 'Pendências' })
    await screen.findByRole('grid')
    within(outstanding).getByRole('button', { name: 'Confirmar Academia' }).focus()
    await user.keyboard('{Enter}')
    expect(api.recurring.confirm).toHaveBeenCalledExactlyOnceWith(4, { month: currentMonth() })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Pendências' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName(/, hoje/))
    expect(document.activeElement?.closest('[role="grid"]')).not.toBeNull()
  })

  it('não há mais a fileira de cards de número', async () => {
    renderAt('/financas?mes=2026-08')
    await chip(/^Receitas/)
    expect(screen.queryByText('Receitas', { selector: '[data-slot="card-description"]' })).toBeNull()
    expect(screen.queryByText('Resultado do mês', { selector: '[data-slot="card-description"]' })).toBeNull()
  })

  it('no mês atual, Pendências e o calendário aparecem, e Fixas a confirmar não; em outro mês, o contrário', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        pending_until_today: [{ rule_id: 4, description: 'Academia', date: todayIso(), amount_cents: -9_000 }],
      }),
    )
    renderAt(`/?mes=${currentMonth()}`)
    expect(await screen.findByRole('region', { name: 'Pendências' })).toBeInTheDocument()
    expect(await screen.findByText('Calendário', { selector: '[data-slot="card-title"]' })).toBeInTheDocument()
    expect(screen.queryByText('Fixas a confirmar', { selector: '[data-slot="card-title"]' })).toBeNull()
  })

  it('se o resumo do mês falha, as Pendências continuam no alto, acima do erro', async () => {
    vi.mocked(api.summary.month).mockRejectedValue(new Error('Sem conexão com o servidor.'))
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        pending_until_today: [{ rule_id: 4, description: 'Academia', date: todayIso(), amount_cents: -9_000 }],
      }),
    )
    renderAt(`/?mes=${currentMonth()}`)
    expect(await screen.findByText('Sem conexão com o servidor.')).toBeInTheDocument()
    const outstanding = await screen.findByRole('region', { name: 'Pendências' })
    expect(within(outstanding).getByRole('button', { name: 'Confirmar Academia' })).toBeInTheDocument()
    const error = screen.getByText('Sem conexão com o servidor.')
    expect(outstanding.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('no mês atual, a caixa rosa dos avisos fica depois das Pendências, e não entre elas e a frase', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        pending_until_today: [{ rule_id: 4, description: 'Academia', date: todayIso(), amount_cents: -9_000 }],
      }),
    )
    vi.mocked(api.notices.list).mockResolvedValue({
      unread: 1,
      items: [
        {
          id: 1,
          kind: 'recurring_due_today',
          data: { description: 'Academia', amount_cents: 9_000, due_date: todayIso() },
          created_at: new Date().toISOString(),
          read_at: null,
          closed_at: null,
        },
      ],
    })
    renderAt(`/?mes=${currentMonth()}`)
    const outstanding = await screen.findByRole('region', { name: 'Pendências' })
    const banner = (await screen.findByRole('button', { name: 'Ver todos' })).parentElement!
    expect(outstanding.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('em outro mês, a caixa rosa dos avisos não aparece, nem com um aviso de hoje não lido', async () => {
    vi.mocked(api.notices.list).mockResolvedValue({
      unread: 1,
      items: [
        {
          id: 1,
          kind: 'recurring_due_today',
          data: { description: 'Academia', amount_cents: 9_000, due_date: todayIso() },
          created_at: new Date().toISOString(),
          read_at: null,
          closed_at: null,
        },
      ],
    })
    const before = addMonths(currentMonth(), -1)
    renderAt(`/?mes=${before}`)
    await screen.findByRole('grid', { name: `Dias de ${formatMonthLabel(before)}` })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('button', { name: 'Ver todos' })).toBeNull()
  })

  it('na troca de mês, só um dia diz "escolhido": nenhum no outro mês até o toque, e hoje de novo na volta', async () => {
    const user = userEvent.setup()
    renderAt(`/?mes=${currentMonth()}`)
    const chosen = () =>
      screen.queryAllByRole('button', { name: /, escolhido/ }).map((button) => button.getAttribute('aria-label'))
    await screen.findByRole('grid', { name: `Dias de ${formatMonthLabel(currentMonth())}` })
    expect(chosen()).toEqual([expect.stringMatching(/, hoje, escolhido$/)])
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }))
    const before = await screen.findByRole('grid', {
      name: `Dias de ${formatMonthLabel(addMonths(currentMonth(), -1))}`,
    })
    expect(chosen()).toEqual([])
    await user.click(within(before).getByRole('button', { name: /^3 de / }))
    expect(chosen()).toEqual([expect.stringMatching(/^3 de \p{L}+, escolhido$/u)])
    // De volta ao mês atual, hoje vem escolhido de novo, e o 3 do mês anterior não fica escolhido em lugar nenhum.
    await user.click(screen.getByRole('button', { name: 'Próximo mês' }))
    await screen.findByRole('grid', { name: `Dias de ${formatMonthLabel(currentMonth())}` })
    expect(chosen()).toEqual([expect.stringMatching(/, hoje, escolhido$/)])
  })

  it('em outro mês, Fixas a confirmar volta e Pendências some', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        pending_until_today: [{ rule_id: 4, description: 'Academia', date: todayIso(), amount_cents: -9_000 }],
      }),
    )
    renderAt('/financas?mes=2026-08')
    expect(await screen.findByText('Fixas a confirmar', { selector: '[data-slot="card-title"]' })).toBeInTheDocument()
    expect(await screen.findByText('Calendário', { selector: '[data-slot="card-title"]' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Pendências' })).toBeNull()
  })

  it('enquanto a fixa de hoje confirma nas Pendências, o Confirmar dela no painel do dia fica desligado', async () => {
    const user = userEvent.setup()
    const today = todayIso()
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({ pending_until_today: [{ rule_id: 4, description: 'Academia', date: today, amount_cents: -9_000 }] }),
    )
    vi.mocked(api.summary.month).mockImplementation(async (asked: string) => ({
      ...SUMMARY,
      month: asked,
      pending:
        asked === currentMonth()
          ? [
              occurrence({
                rule_id: 4,
                description: 'Academia',
                date: today,
                amount_cents: 9_000,
                payment_month: asked,
              }),
            ]
          : [],
    }))
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockImplementation(() => new Promise<Transaction>(() => {}))
    renderAt(`/?mes=${currentMonth()}`)
    const outstanding = await screen.findByRole('region', { name: 'Pendências' })
    const dayPanel = await screen.findByRole('region', { name: /-feira|Sábado|Domingo/ })
    await user.click(within(outstanding).getByRole('button', { name: 'Confirmar Academia' }))
    expect(within(dayPanel).getByRole('button', { name: 'Confirmar Academia' })).toBeDisabled()
    expect(api.recurring.confirm).toHaveBeenCalledOnce()
  })
})

describe('DashboardPage, aviso de standby', () => {
  beforeEach(() => {
    vi.mocked(api.summary.month).mockReset().mockResolvedValue(SUMMARY)
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
    vi.mocked(api.invoices.list).mockReset().mockResolvedValue({ imports: [], standby_count: 2, standby_cents: 5000 })
  })

  it('fala de importações, não só de faturas', async () => {
    renderAt('/financas?mes=2026-08')
    expect(await screen.findByText('Importações com itens em standby')).toBeInTheDocument()
    expect(plain(screen.getByText(/item\(ns\) em standby/).textContent)).toBe('2 item(ns) em standby (R$ 50,00)')
  })
})

describe('DashboardPage, previsão do mês', () => {
  beforeEach(() => {
    vi.mocked(api.summary.month).mockReset().mockResolvedValue(SUMMARY)
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
    vi.mocked(api.invoices.list).mockReset().mockResolvedValue({ imports: [], standby_count: 0, standby_cents: 0 })
    vi.mocked(api.forecast.month).mockReset().mockResolvedValue(forecast())
  })

  it('no mês atual mostra o resumo: provável, gasto, teto e quantas categorias estão acima do normal', async () => {
    renderAt(`/?mes=${currentMonth()}`)
    const card = (await screen.findByText('Previsão do mês')).closest('[data-slot="card"]') as HTMLElement
    expect(await within(card).findByText('R$ 360,00')).toBeInTheDocument()
    expect(plain(within(card).getByText(/^Já comprometido/).textContent)).toBe(
      'Já comprometido R$ 330,00 · máximo provável R$ 450,00',
    )
    expect(within(card).getByText('1 categoria acima do normal')).toBeInTheDocument()
    expect(within(card).queryByText('Mercado')).not.toBeInTheDocument()
    expect(api.forecast.month).toHaveBeenCalled()
    expect(within(card).getByRole('link', { name: 'Ver previsão' })).toHaveAttribute('href', '/planejamento#previsao')
  })

  it('com menos de 3 meses fechados, o card diz que os dados são insuficientes', async () => {
    vi.mocked(api.forecast.month).mockResolvedValue(forecast({ history_months: 2 }))
    renderAt(`/?mes=${currentMonth()}`)
    expect(await screen.findByText('Dados insuficientes para prever.')).toBeInTheDocument()
    expect(screen.getByText('A previsão começa com 3 meses fechados de histórico; você tem 2.')).toBeInTheDocument()
    expect(screen.queryByText(/^Já comprometido/)).not.toBeInTheDocument()
  })

  it('a coluna da direita empilha Até o próximo salário, Previsão e Cartões, sem buraco entre eles', async () => {
    renderAt(`/?mes=${currentMonth()}`)
    const forecastCard = await screen.findByText('Previsão do mês')
    const title = (name: string) => screen.getByText(name, { selector: '[data-slot="card-title"]' })
    const column = title('Até o próximo salário').closest('[data-dashboard-column]') as HTMLElement
    expect(column).toContainElement(forecastCard)
    expect(column).toContainElement(title('Cartões'))
    expect(column).not.toContainElement(title('Orçamento do mês'))
    const order = [title('Até o próximo salário'), forecastCard, title('Cartões')]
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('em outro mês o card some e a previsão nem é buscada', async () => {
    renderAt('/financas?mes=2026-08')
    await screen.findByText('Cartões', { selector: '[data-slot="card-title"]' })
    expect(screen.queryByText('Previsão do mês')).not.toBeInTheDocument()
    expect(api.forecast.month).not.toHaveBeenCalled()
  })
})

describe('DashboardPage, mês de pagamento', () => {
  const sectionOf = async (title: string) =>
    (await screen.findByText(title, { selector: '[data-slot="card-title"]' })).closest<HTMLElement>(
      '[data-slot="card"]',
    )!

  beforeEach(() => {
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([])
    vi.mocked(api.invoices.list).mockReset().mockResolvedValue({ imports: [], standby_count: 0, standby_cents: 0 })
  })

  it('"Para pagar depois" mostra as compras do mês que entram em faturas seguintes', async () => {
    const deferred = [{ card_id: 7, card_name: 'PicPay', payment_month: '2026-12', total_cents: 31_905 }]
    vi.mocked(api.summary.month)
      .mockReset()
      .mockResolvedValue({ ...SUMMARY, deferred })
    renderAt('/financas?mes=2026-08')
    const section = await sectionOf('Para pagar depois')
    expect(within(section).getByText('PicPay')).toBeInTheDocument()
    expect(plain(within(section).getByText(/entra em/).textContent)).toBe('R$ 319,05 · entra em dez/2026')
  })

  it('sem compras para depois, o card some', async () => {
    vi.mocked(api.summary.month).mockReset().mockResolvedValue(SUMMARY)
    renderAt('/financas?mes=2026-08')
    await sectionOf('Para onde foi o dinheiro')
    expect(screen.queryByText('Para pagar depois')).not.toBeInTheDocument()
  })

  it('fixa no cartão diz em que mês entra; o resto não', async () => {
    const pending = [
      {
        rule_id: 1,
        description: 'Streaming',
        kind: 'expense' as const,
        amount_cents: 2_000,
        date: '2026-08-20',
        category_id: 1,
        bucket: 'wants' as const,
        payment_method: 'credit_card' as const,
        card_id: 7,
        payment_month: '2026-09',
      },
      {
        rule_id: 2,
        description: 'Aluguel',
        kind: 'expense' as const,
        amount_cents: 150_000,
        date: '2026-08-10',
        category_id: 1,
        bucket: 'needs' as const,
        payment_method: 'bank_slip' as const,
        card_id: null,
        payment_month: '2026-08',
      },
    ]
    vi.mocked(api.summary.month)
      .mockReset()
      .mockResolvedValue({ ...SUMMARY, pending })
    renderAt('/financas?mes=2026-08')
    const section = await sectionOf('Fixas a confirmar')
    expect(within(section).getAllByText(/entra em/)).toHaveLength(1)
    expect(within(section).getByText(/entra em set\/2026/)).toBeInTheDocument()
  })

  it('os textos explicam a regra: o chip de Gastos diz o previsto e o cartão entra no mês da fatura', async () => {
    const pendingFlow = { realized_cents: 0, pending_cents: 30_000, total_cents: 30_000 }
    vi.mocked(api.summary.month)
      .mockReset()
      .mockResolvedValue({ ...SUMMARY, needs: pendingFlow })
    renderAt('/financas?mes=2026-08')
    const spending = await screen.findByText(/^Gastos/, { selector: '[data-slot="chip"]' })
    expect(plain(spending.textContent)).toBe('Gastos ↓ R$ 300,00, dos quais R$ 300,00 previstos')
    expect(screen.getByText(/compras no cartão entram no mês em que a fatura vence/)).toBeInTheDocument()
  })
})

describe('DashboardPage, fixas a confirmar', () => {
  const RENT = {
    rule_id: 1,
    description: 'Aluguel',
    kind: 'expense' as const,
    amount_cents: 150_000,
    date: '2026-08-10',
    category_id: 1,
    bucket: 'needs' as const,
    payment_method: 'bank_slip' as const,
    card_id: null,
    payment_month: '2026-08',
  }

  function pendingIn(month: string, ...pending: MonthSummary['pending']) {
    vi.mocked(api.summary.month)
      .mockReset()
      .mockImplementation(async (asked: string) => ({
        ...SUMMARY,
        month: asked,
        pending: asked === month ? pending : [],
      }))
    vi.mocked(api.recurring.confirm)
      .mockReset()
      .mockResolvedValue({} as Transaction)
  }

  it('a fixa vencida pede o dia em que o dinheiro saiu, com o dia da agenda marcado', async () => {
    const user = userEvent.setup()
    pendingIn('2026-08', RENT)
    renderAt('/financas?mes=2026-08')
    await user.click(await screen.findByRole('button', { name: 'Confirmar Aluguel' }))
    expect(api.recurring.confirm).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Dia em que o dinheiro saiu')).toHaveValue('2026-08-10')
    await user.click(screen.getByRole('button', { name: 'Confirmar Aluguel' }))
    expect(api.recurring.confirm).toHaveBeenCalledWith(1, { month: '2026-08', date: '2026-08-10' })
  })

  it('o aporte na Poupança a confirmar sai na cor do grupo, sem seta', async () => {
    pendingIn('2026-08', { ...RENT, rule_id: 3, description: 'Aporte', amount_cents: 30_000, bucket: 'savings' })
    renderAt('/financas?mes=2026-08')
    const line = (await screen.findByRole('button', { name: 'Confirmar Aporte' })).closest('li')!
    expect(within(line).getByText('R$ 300,00').closest('.text-savings')).not.toBeNull()
    expect(line.textContent).not.toMatch(/[↑↓]/)
  })

  it('a receita vencida pergunta o dia em que o dinheiro entrou', async () => {
    const user = userEvent.setup()
    pendingIn('2026-08', { ...RENT, rule_id: 2, description: 'Salário', kind: 'income', bucket: null })
    renderAt('/financas?mes=2026-08')
    await user.click(await screen.findByRole('button', { name: 'Confirmar Salário' }))
    expect(screen.getByLabelText('Dia em que o dinheiro entrou')).toHaveValue('2026-08-10')
  })

  it('no mês atual, a fixa do mês anterior a confirmar aparece nas Pendências', async () => {
    const user = userEvent.setup()
    const previous = addMonths(currentMonth(), -1)
    const late = `${previous}-10`
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({ pending_until_today: [{ rule_id: 1, description: 'Aluguel', date: late, amount_cents: -150_000 }] }),
    )
    pendingIn(previous, { ...RENT, date: late, payment_month: previous })
    renderAt('/financas')
    const outstanding = await screen.findByRole('region', { name: 'Pendências' })
    expect(within(outstanding).getByText(`era para ${formatDayMonth(late)}`)).toBeInTheDocument()
    await user.click(within(outstanding).getByRole('button', { name: 'Confirmar Aluguel' }))
    await user.click(within(outstanding).getByRole('button', { name: 'Confirmar Aluguel' }))
    expect(api.recurring.confirm).toHaveBeenCalledWith(1, { month: previous, date: late })
  })

  it('a fixa no cartão vencida confirma num clique, sem perguntar o dia', async () => {
    const user = userEvent.setup()
    const netflix = {
      ...RENT,
      rule_id: 9,
      description: 'Netflix',
      payment_method: 'credit_card' as const,
      card_id: 7,
      payment_month: '2026-09',
    }
    pendingIn('2026-08', netflix)
    renderAt('/financas?mes=2026-08')
    await user.click(await screen.findByRole('button', { name: 'Confirmar Netflix' }))
    expect(api.recurring.confirm).toHaveBeenCalledWith(9, { month: '2026-08' })
    expect(screen.queryByLabelText('Dia em que o dinheiro saiu')).not.toBeInTheDocument()
  })
})

describe('DashboardPage, olho fechado', () => {
  afterEach(() => setValuesHidden(false))

  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    const month = currentMonth()
    const flow = { realized_cents: 10_000, pending_cents: 30_000, total_cents: 40_000 }
    vi.mocked(api.summary.month).mockResolvedValue({
      ...SUMMARY,
      month,
      income: flow,
      needs: flow,
      savings: flow,
      balance_cents: 12_000,
      by_category: [{ category_id: 1, name: 'Mercado', icon: '', total_cents: 5_000 }],
      deferred: [{ card_id: 7, card_name: 'PicPay', payment_month: addMonths(month, 1), total_cents: 31_905 }],
    })
    const open = { ...CARD.current_invoice, month, total_cents: 99_900, paid_cents: 10_000 }
    vi.mocked(api.cards.list).mockResolvedValue([{ ...CARD, current_invoice: open }])
    vi.mocked(api.cards.invoice).mockResolvedValue({ ...AUGUST_DUE, month: addMonths(month, -1) })
    vi.mocked(api.invoices.list).mockResolvedValue({ imports: [], standby_count: 2, standby_cents: 5_000 })
    vi.mocked(api.leftover.get).mockResolvedValue(
      leftover({
        end_cents: 5_000,
        pending_until_today: [{ rule_id: 4, description: 'Academia', date: todayIso(), amount_cents: -9_000 }],
      }),
    )
    vi.mocked(api.transactions.list).mockResolvedValue([
      entry({ id: 1, description: 'Café', date: todayIso(), amount_cents: 750 }),
    ])
    setValuesHidden(true)
    renderAt(`/?mes=${month}`)
    await screen.findByText('Mercado')
    await screen.findByRole('region', { name: 'Pendências' })
    await screen.findByText('Café')
    await screen.findByText(/^Receitas/, { selector: '[data-slot="chip"]' })
    await within(await cardsSection()).findByText(/Aberta agora/)
    await screen.findByText(/item\(ns\) em standby/)
    expectNoMaskSpoken()
  })
})
