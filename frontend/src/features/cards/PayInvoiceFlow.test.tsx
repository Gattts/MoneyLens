import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { leftover, leftoverItem } from '@/features/dashboard/test-data'
import { card, invoice } from '@/features/today/test-data'
import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { LeftoverItem } from '@/lib/types'

import { spokenText } from '@/test/spoken-text'

import { PayInvoiceFlow } from './PayInvoiceFlow'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      leftover: { get: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn(), invoice: vi.fn() },
    },
  }
})

const TODAY = '2026-11-30'
const NUBANK = card({ id: 1, name: 'Nubank' })
const INTER = card({ id: 2, name: 'Inter' })

function bill(overrides: Partial<LeftoverItem>): LeftoverItem {
  return leftoverItem({
    kind: 'invoice',
    amount_cents: -30_000,
    paid_by_other: false,
    status: 'closed',
    closing_date: '2026-11-26',
    prepaid_cents: 0,
    ...overrides,
  })
}

/** A do Nubank de outubro, que o banco cobrou em 10/11 sem pagamento. */
const NUBANK_LATE = bill({
  name: 'Nubank',
  card_id: 1,
  invoice_month: '2026-10',
  status: 'overdue',
  date: TODAY,
  due_date: '2026-11-10',
  amount_cents: -50_000,
})
/** A do Inter de novembro: impressa para 10/12, cobrada pelo banco em 11/12. */
const INTER_NEXT = bill({
  name: 'Inter',
  card_id: 2,
  invoice_month: '2026-11',
  date: '2026-12-11',
  due_date: '2026-12-11',
})

function Where() {
  return <output aria-label="Endereço">{useLocation().pathname}</output>
}

function renderFlow() {
  const onClose = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PayInvoiceFlow today={TODAY} onClose={onClose} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { onClose, client }
}

const rows = (dialog: HTMLElement) => within(dialog).getAllByRole('listitem')

describe('PayInvoiceFlow', () => {
  beforeEach(() => {
    vi.mocked(api.cards.list).mockReset().mockResolvedValue([NUBANK, INTER])
    vi.mocked(api.cards.invoice)
      .mockReset()
      .mockImplementation((cardId) =>
        Promise.resolve(
          cardId === 1
            ? invoice({ card_id: 1, month: '2026-10', due_date: '2026-11-10', shown_due_date: '2026-11-10' })
            : invoice({ card_id: 2, month: '2026-11', due_date: '2026-12-11', shown_due_date: '2026-12-10' }),
        ),
      )
    vi.mocked(api.leftover.get).mockReset()
  })
  afterEach(() => {
    setValuesHidden(false)
  })

  it('com uma fatura, abre a janela dela', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [INTER_NEXT] }))
    renderFlow()
    expect(await screen.findByRole('dialog', { name: 'Fatura Inter' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Qual fatura?' })).not.toBeInTheDocument()
  })

  it('a janela da fatura fica aberta quando os dados voltam depois de pagar, e fechar encerra', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [INTER_NEXT] }))
    const { onClose, client } = renderFlow()
    await screen.findByRole('dialog', { name: 'Fatura Inter' })
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [] }))
    await act(() => client.invalidateQueries())
    expect(api.leftover.get).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('dialog', { name: 'Fatura Inter' })).toBeInTheDocument()
    expect(screen.queryByText(/Nenhuma fatura para pagar/)).not.toBeInTheDocument()
    await userEvent.setup().keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('com várias, pergunta qual: a vencida na frente, e o texto da data do card Dinheiro', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [INTER_NEXT, NUBANK_LATE] }))
    renderFlow()
    const dialog = await screen.findByRole('dialog', { name: 'Qual fatura?' })
    await within(dialog).findByText('vence 10/12 · o banco cobra em 11/12')
    const [first, second] = rows(dialog)
    expect(rows(dialog)).toHaveLength(2)
    expect(within(first).getByText('Fatura do Nubank de outubro')).toBeInTheDocument()
    expect(within(first).getByText('venceu em 10/11, sem pagamento registrado')).toBeInTheDocument()
    expect(first).toHaveTextContent('R$ 500,00')
    expect(within(second).getByText('Fatura do Inter de novembro')).toBeInTheDocument()
    expect(second).toHaveTextContent('R$ 300,00')
    await userEvent.setup().click(within(second).getByRole('button'))
    expect(await screen.findByRole('dialog', { name: 'Fatura Inter' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Qual fatura?' })).not.toBeInTheDocument()
  })

  it('enquanto a fatura de uma linha carrega, a linha é um esqueleto, sem a data', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [INTER_NEXT, NUBANK_LATE] }))
    vi.mocked(api.cards.invoice).mockReturnValue(new Promise(() => {}))
    renderFlow()
    const dialog = await screen.findByRole('dialog', { name: 'Qual fatura?' })
    await within(dialog).findAllByRole('listitem')
    for (const row of rows(dialog)) {
      expect(row.querySelector('[data-slot="skeleton"]')).not.toBeNull()
    }
    expect(within(dialog).queryByText(/venc/)).not.toBeInTheDocument()
  })

  it('com o olho fechado, nenhuma linha mostra o valor', async () => {
    setValuesHidden(true)
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [INTER_NEXT, NUBANK_LATE] }))
    renderFlow()
    const dialog = await screen.findByRole('dialog', { name: 'Qual fatura?' })
    await within(dialog).findByText('Fatura do Inter de novembro')
    expect(dialog.textContent).not.toMatch(/R\$\s?\d/)
    expect(spokenText(dialog)).toContain('valor oculto')
  })

  it('sem nenhuma, diz até quando olhou e leva a Cartões', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ horizon: '2027-01-05', items: [leftoverItem({})] }))
    const { onClose } = renderFlow()
    const dialog = await screen.findByRole('dialog', { name: 'Qual fatura?' })
    expect(await within(dialog).findByText('Nenhuma fatura para pagar até 05/01.')).toBeInTheDocument()
    const link = within(dialog).getByRole('link', { name: 'Ver cartões' })
    expect(link).toHaveAttribute('href', '/cartoes')
    await userEvent.setup().click(link)
    // O onClose daqui não desmonta a janela modal, que deixa o resto da tela fora do alcance (por isso o hidden).
    expect(screen.getByRole('status', { name: 'Endereço', hidden: true })).toHaveTextContent('/cartoes')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('com erro ao carregar, a janela oferece Tentar de novo', async () => {
    vi.mocked(api.leftover.get).mockRejectedValueOnce(new Error('Falhou a sobra.'))
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [INTER_NEXT, NUBANK_LATE] }))
    renderFlow()
    const dialog = await screen.findByRole('dialog', { name: 'Qual fatura?' })
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Falhou a sobra.')
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Tentar de novo' }))
    expect(await within(dialog).findByText('Fatura do Nubank de outubro')).toBeInTheDocument()
    expect(api.leftover.get).toHaveBeenCalledTimes(2)
  })

  it('fechar a pergunta encerra o fluxo', async () => {
    vi.mocked(api.leftover.get).mockResolvedValue(leftover({ items: [INTER_NEXT, NUBANK_LATE] }))
    const { onClose } = renderFlow()
    await screen.findByRole('dialog', { name: 'Qual fatura?' })
    await userEvent.setup().keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
