import { addMonths, currentMonth, formatMonthShort, todayIso } from '@/lib/dates'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import { keys } from '@/lib/queries'
import { expectNoMaskSpoken, spokenText } from '@/test/spoken-text'

import { AlertBanner } from './AlertBanner'
import { AlertBell } from './AlertBell'
import { AlertsProvider } from './AlertsPanel'
import { LimitsCard } from './LimitsCard'
import { alertMessage } from './limit-labels'
import { alert, alerts, limit, notice, notices } from './test-data'
import { useAlertToast } from './useAlertToast'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      alerts: { list: vi.fn(), read: vi.fn() },
      notices: { list: vi.fn(), read: vi.fn(), close: vi.fn() },
      limits: { ...original.api.limits, list: vi.fn() },
    },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

/** A data de daqui a `count` dias, "AAAA-MM-DD" no fuso local. */
function inDays(count: number) {
  const [year, month, day] = todayIso().split('-').map(Number)
  return todayIso(new Date(year, month - 1, day + count))
}

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

function renderWith(children: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AlertsProvider>{children}</AlertsProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function ToastProbe({ onToday = false, fromNotice = false }: { onToday?: boolean; fromNotice?: boolean }) {
  useAlertToast(onToday, fromNotice)
  return null
}

const FOUR = [
  alert({ id: 1, name: 'Comida fora' }),
  alert({ id: 2, name: 'Delivery', kind: 'reached_50' }),
  alert({ id: 3, name: 'Lazer', kind: 'reached_100', spent_cents: 31_500 }),
  alert({ id: 4, name: 'Mercado', kind: 'forecast', spent_cents: 20_000, forecast_cents: 34_000 }),
]

describe('sino de avisos', () => {
  beforeEach(() => {
    vi.mocked(api.alerts.list)
      .mockReset()
      .mockResolvedValue(alerts(FOUR.slice(0, 2)))
    vi.mocked(api.alerts.read)
      .mockReset()
      .mockResolvedValue(alerts(FOUR.slice(0, 2).map((item) => ({ ...item, read_at: '2026-10-27T13:00:00Z' }))))
    vi.mocked(api.limits.list).mockReset().mockResolvedValue([])
    vi.mocked(api.notices.list).mockReset().mockResolvedValue(notices([]))
    vi.mocked(api.notices.read).mockReset().mockResolvedValue(notices([]))
    vi.mocked(toast).mockReset()
    sessionStorage.clear()
  })

  it('alertMessage monta os quatro textos', () => {
    expect(plain(alertMessage(alert({ kind: 'reached_50', spent_cents: 15_000 })))).toBe(
      'Comida fora chegou a 50% do teto: R$ 150,00 de R$ 300,00.',
    )
    expect(plain(alertMessage(alert()))).toBe('Comida fora chegou a 90% do teto: R$ 270,00 de R$ 300,00.')
    expect(plain(alertMessage(alert({ kind: 'reached_100', spent_cents: 31_500 })))).toBe(
      'Comida fora passou do teto: R$ 315,00 de R$ 300,00.',
    )
    expect(plain(alertMessage(alert({ kind: 'forecast', spent_cents: 20_000, forecast_cents: 34_000 })))).toBe(
      'Comida fora deve passar do teto: previsão de R$ 340,00 para R$ 300,00.',
    )
  })

  it('o sino mostra a contagem e abrir o painel marca como lidos', async () => {
    const user = userEvent.setup()
    renderWith(<AlertBell />)
    const bell = await screen.findByRole('button', { name: 'Avisos' })
    expect(await within(bell).findByText('2')).toBeInTheDocument()
    await user.click(bell)
    expect(vi.mocked(api.alerts.read)).toHaveBeenCalledWith()
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getByText(/Comida fora chegou a 90% do teto/)).toBeInTheDocument()
    await vi.waitFor(() => expect(within(bell).queryByText('2')).not.toBeInTheDocument())
  })

  it('o sino sem alertas não mostra número e o painel diz que não há nada', async () => {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([]))
    const user = userEvent.setup()
    renderWith(<AlertBell />)
    const bell = await screen.findByRole('button', { name: 'Avisos' })
    expect(bell.textContent).toBe('')
    await user.click(bell)
    expect(await screen.findByText('Nenhum aviso ainda.')).toBeInTheDocument()
    expect(vi.mocked(api.alerts.read)).not.toHaveBeenCalled()
    expect(vi.mocked(api.notices.read)).not.toHaveBeenCalled()
  })

  it('o aviso do Resumo mostra até 3 não lidos e Ver todos abre o painel', async () => {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts(FOUR))
    const user = userEvent.setup()
    renderWith(<AlertBanner />)
    expect(await screen.findByText(/Comida fora chegou a 90%/)).toBeInTheDocument()
    expect(screen.getByText(/Delivery chegou a 50%/)).toBeInTheDocument()
    expect(screen.getByText(/Lazer passou do teto/)).toBeInTheDocument()
    expect(screen.queryByText(/Mercado deve passar/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ver todos' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('com o olho fechado, o aviso do Resumo e o painel do sino não leem bolinhas', async () => {
    setValuesHidden(true)
    try {
      const user = userEvent.setup()
      const { container } = renderWith(
        <>
          <AlertBanner />
          <AlertBell />
        </>,
      )
      await screen.findByText(/Comida fora chegou a 90%/)
      expectNoMaskSpoken(container)
      await user.click(screen.getByRole('button', { name: 'Avisos' }))
      expectNoMaskSpoken(await screen.findByRole('dialog'))
    } finally {
      setValuesHidden(false)
    }
  })

  it('o aviso do Resumo some sem alertas não lidos', async () => {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert({ read_at: '2026-10-27T13:00:00Z' })]))
    const { container } = renderWith(<AlertBanner />)
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })

  it('o card mostra os 5 tetos ativos de maior percentual e some sem tetos', async () => {
    const names = ['Lazer', 'Delivery', 'Mercado', 'Comida fora', 'Farmácia', 'Transporte']
    vi.mocked(api.limits.list).mockResolvedValue([
      ...names.map((name, index) => limit({ id: index + 1, category_id: index + 1, name, percent: 90 - index * 10 })),
      limit({ id: 9, category_id: 9, name: 'Antiga', active: false }),
    ])
    renderWith(<LimitsCard />)
    expect(await screen.findByText('Tetos do mês')).toBeInTheDocument()
    for (const name of names.slice(0, 5)) expect(screen.getByText(name)).toBeInTheDocument()
    expect(screen.queryByText('Transporte')).not.toBeInTheDocument()
    expect(screen.queryByText('Antiga')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver tetos' })).toHaveAttribute('href', '/planejamento#tetos')
  })

  it('o card some quando não há teto ativo', async () => {
    vi.mocked(api.limits.list).mockResolvedValue([limit({ active: false })])
    const { container } = renderWith(<LimitsCard />)
    await vi.waitFor(() => expect(vi.mocked(api.limits.list)).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })

  it('o aviso ao entrar aparece uma vez por sessão', async () => {
    const first = renderWith(<ToastProbe />)
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith('Você tem 2 avisos'))
    first.unmount()
    renderWith(<ToastProbe />)
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalledTimes(2))
    expect(vi.mocked(toast)).toHaveBeenCalledTimes(1)
  })

  /** Entra com um alerta e, durante a sessão, aparece outro: o conteúdo do segundo aviso rápido, desenhado. */
  async function newAlertToast() {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert({ id: 1 })]))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <ToastProbe />
      </QueryClientProvider>,
    )
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith('Você tem 1 aviso'))
    vi.mocked(api.alerts.list).mockResolvedValue(
      alerts([alert({ id: 2, kind: 'reached_100', spent_cents: 31_500 }), alert({ id: 1 })]),
    )
    await act(() => client.invalidateQueries({ queryKey: keys.alerts }))
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledTimes(2))
    return render(<>{vi.mocked(toast).mock.calls[1][0] as ReactNode}</>).container
  }

  it('um alerta novo durante a sessão aparece num aviso rápido com o texto dele', async () => {
    const content = await newAlertToast()
    expect(plain(content.textContent)).toBe('Comida fora passou do teto: R$ 315,00 de R$ 300,00.')
  })

  it('com o olho fechado, o aviso rápido de um alerta novo não é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      const content = await newAlertToast()
      expectNoMaskSpoken(content)
      expect(spokenText(content)).toBe('Comida fora passou do teto: valor oculto de valor oculto.')
    } finally {
      setValuesHidden(false)
    }
  })

  it('na Hoje, o aviso ao entrar espera a primeira página fora dela, e aparece uma vez só', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = (onToday: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AlertsProvider>
            <ToastProbe onToday={onToday} />
          </AlertsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(view(true))
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalled())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(vi.mocked(toast)).not.toHaveBeenCalled()
    rerender(view(false))
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith('Você tem 2 avisos'))
    rerender(view(true))
    rerender(view(false))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(vi.mocked(toast)).toHaveBeenCalledOnce()
  })

  it('chegando da Hoje pelo aviso das pendências, a contagem não aparece nessa página nem depois', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = (onToday: boolean, fromNotice: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AlertsProvider>
            <ToastProbe onToday={onToday} fromNotice={fromNotice} />
          </AlertsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(view(true, false))
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalled())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    // O "Ver pendências" leva ao Resumo: o aviso da Hoje já falou do que há para resolver, e a contagem cobriria a 1ª.
    rerender(view(false, true))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    rerender(view(false, false))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(vi.mocked(toast)).not.toHaveBeenCalled()
  })

  it('chegando da Hoje pelo aviso das pendências, a contagem conta como dada: depois de recarregar, ela não aparece', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = (onToday: boolean, fromNotice: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AlertsProvider>
            <ToastProbe onToday={onToday} fromNotice={fromNotice} />
          </AlertsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender, unmount } = render(view(true, false))
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalled())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    rerender(view(false, true))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    unmount()
    // Recarregar a página na mesma aba começa o app de novo, com o mesmo sessionStorage.
    renderWith(<ToastProbe />)
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalledTimes(2))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(vi.mocked(toast)).not.toHaveBeenCalled()
  })

  it('chegando da Hoje pelo aviso das pendências, um alerta novo ainda aparece num aviso rápido com o texto dele', async () => {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert({ id: 1 })]))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = (onToday: boolean, fromNotice: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AlertsProvider>
            <ToastProbe onToday={onToday} fromNotice={fromNotice} />
          </AlertsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(view(true, false))
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalled())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    rerender(view(false, true))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    vi.mocked(api.alerts.list).mockResolvedValue(
      alerts([alert({ id: 2, kind: 'reached_100', spent_cents: 31_500 }), alert({ id: 1 })]),
    )
    await act(() => client.invalidateQueries({ queryKey: keys.alerts }))
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledOnce())
    const content = render(<>{vi.mocked(toast).mock.calls[0][0] as ReactNode}</>).container
    expect(plain(content.textContent)).toBe('Comida fora passou do teto: R$ 315,00 de R$ 300,00.')
  })

  it('chegando da Hoje pelo aviso das pendências com o sino ainda carregando, a contagem não aparece quando ele chega', async () => {
    let release: (value: Awaited<ReturnType<typeof api.alerts.list>>) => void = () => {}
    vi.mocked(api.alerts.list).mockReturnValue(new Promise((resolve) => (release = resolve)))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = (onToday: boolean, fromNotice: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AlertsProvider>
            <ToastProbe onToday={onToday} fromNotice={fromNotice} />
          </AlertsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(view(true, false))
    await vi.waitFor(() => expect(vi.mocked(api.alerts.list)).toHaveBeenCalled())
    // O toque no "Ver pendências": as linhas já estão no cache, e as Pendências tiram o # antes de o sino chegar.
    rerender(view(false, true))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    rerender(view(false, false))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    await act(async () => release(alerts(FOUR.slice(0, 2))))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(vi.mocked(toast)).not.toHaveBeenCalled()
  })

  it('um #pendencias sem ter passado pela Hoje (um link de fora) não cala a contagem', async () => {
    renderWith(<ToastProbe fromNotice />)
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith('Você tem 2 avisos'))
  })

  it('o aviso ao entrar fala no singular com um alerta', async () => {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert()]))
    renderWith(<ToastProbe />)
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith('Você tem 1 aviso'))
  })
})

describe('alertas e avisos juntos', () => {
  const overdue = notice({ id: 1, created_at: '2026-10-27T13:00:00Z' })
  const duplicate = notice({
    id: 2,
    kind: 'duplicate_charge',
    created_at: '2026-10-27T11:00:00Z',
    closed_at: '2026-10-27T11:30:00Z',
    data: { description: 'UBER *TRIP', amount_cents: 2_390, dates: ['2026-11-10', '2026-11-10'], card_name: null },
  })

  beforeEach(() => {
    vi.mocked(api.alerts.list).mockReset().mockResolvedValue(alerts([]))
    vi.mocked(api.alerts.read).mockReset().mockResolvedValue(alerts([]))
    vi.mocked(api.notices.list).mockReset().mockResolvedValue(notices([]))
    vi.mocked(api.notices.read).mockReset().mockResolvedValue(notices([]))
    vi.mocked(toast).mockReset()
    sessionStorage.clear()
  })

  it('o sino soma alertas e avisos e abrir marca os dois como lidos', async () => {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts(FOUR.slice(0, 2)))
    vi.mocked(api.notices.list).mockResolvedValue(notices([overdue]))
    vi.mocked(api.notices.read).mockResolvedValue(notices([{ ...overdue, read_at: '2026-10-27T14:00:00Z' }]))
    const user = userEvent.setup()
    renderWith(<AlertBell />)
    const bell = await screen.findByRole('button', { name: 'Avisos' })
    expect(await within(bell).findByText('3')).toBeInTheDocument()
    await user.click(bell)
    expect(vi.mocked(api.alerts.read)).toHaveBeenCalledWith()
    expect(vi.mocked(api.notices.read)).toHaveBeenCalledWith()
    await vi.waitFor(() => expect(within(bell).queryByText('3')).not.toBeInTheDocument())
  })

  it('o painel mistura alertas e avisos do mais novo e marca o fechado como Resolvido', async () => {
    const read = '2026-10-27T14:00:00Z'
    const limitAlert = alert({ created_at: '2026-10-27T12:00:00Z' })
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([limitAlert]))
    vi.mocked(api.alerts.read).mockResolvedValue(alerts([{ ...limitAlert, read_at: read }]))
    vi.mocked(api.notices.list).mockResolvedValue(notices([overdue, duplicate]))
    vi.mocked(api.notices.read).mockResolvedValue(notices([{ ...overdue, read_at: read }, duplicate]))
    const user = userEvent.setup()
    renderWith(<AlertBell />)
    await user.click(await screen.findByRole('button', { name: 'Avisos' }))
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getByRole('heading', { name: 'Avisos' })).toBeInTheDocument()
    await vi.waitFor(() => expect(within(panel).getAllByRole('listitem')).toHaveLength(3))
    const items = within(panel)
      .getAllByRole('listitem')
      .map((item) => plain(item.textContent))
    expect(items[0]).toContain('Fatura do Nubank venceu em 05/11 sem pagamento: faltam R$ 78,80')
    expect(items[1]).toContain('Comida fora chegou a 90%')
    expect(items[2]).toContain('Possível cobrança duplicada: UBER *TRIP R$ 23,90 duas vezes em 10/11')
    expect(items[2]).toContain('Resolvido')
    expect(items[0]).not.toContain('Resolvido')
  })

  it('o aviso do Resumo mostra lembrete de hoje e vencido, mas não o de 2 dias nem detecções', async () => {
    vi.mocked(api.notices.list).mockResolvedValue(
      notices([
        overdue,
        notice({ id: 3, kind: 'recurring_due_today', data: { description: 'Aluguel', due_date: '2026-11-10' } }),
        notice({ id: 4, kind: 'invoice_due_soon', data: { card_name: 'Inter', due_date: inDays(2) } }),
        { ...duplicate, closed_at: null },
      ]),
    )
    renderWith(<AlertBanner />)
    expect(await screen.findByText(/Fatura do Nubank venceu em 05\/11/)).toBeInTheDocument()
    expect(screen.getByText('Aluguel vence hoje')).toBeInTheDocument()
    expect(screen.queryByText(/Fatura do Inter/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Possível cobrança duplicada/)).not.toBeInTheDocument()
  })

  it('ao entrar, o aviso rápido conta só os destacados', async () => {
    vi.mocked(api.alerts.list).mockResolvedValue(alerts([alert()]))
    vi.mocked(api.notices.list).mockResolvedValue(notices([overdue, { ...duplicate, closed_at: null }]))
    renderWith(<ToastProbe />)
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith('Você tem 2 avisos'))
    expect(vi.mocked(toast)).toHaveBeenCalledTimes(1)
  })

  it('lembrete vencido novo durante a sessão vira aviso rápido com o texto dele', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <ToastProbe />
      </QueryClientProvider>,
    )
    await vi.waitFor(() => expect(client.getQueryData(keys.notices)).toBeDefined())
    vi.mocked(api.notices.list).mockResolvedValue(notices([overdue]))
    await act(() => client.invalidateQueries({ queryKey: keys.notices }))
    await vi.waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledTimes(1))
    const content = render(<>{vi.mocked(toast).mock.calls[0][0] as ReactNode}</>).container
    expect(plain(content.textContent)).toBe('Fatura do Nubank venceu em 05/11 sem pagamento: faltam R$ 78,80')
  })
})

describe('alerta de um mês seguinte', () => {
  it('cita o mês do teto quando não é o atual', () => {
    const later = addMonths(currentMonth(), 1)
    const text = plain(alertMessage(alert({ kind: 'reached_90', spent_cents: 27_000, month: later })))
    expect(text).toBe(`Comida fora chegou a 90% do teto de ${formatMonthShort(later)}: R$ 270,00 de R$ 300,00.`)
  })
})
