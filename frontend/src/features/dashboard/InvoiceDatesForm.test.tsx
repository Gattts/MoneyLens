import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api, ApiError } from '@/lib/api'
import type { Card, InvoiceSummary } from '@/lib/types'

import { InvoiceDatesForm } from './InvoiceDatesForm'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: { ...original.api, cards: { ...original.api.cards, saveDates: vi.fn(), previewDates: vi.fn() } },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

// O Inter fecha num dia fixo; o Nubank, 7 dias antes da cobrança.
const FIXED = { due_day: 12, due_offset: 0, due_shift: 'next', closing_day: 5, closing_gap: null, gap_from: null }
const CARD = { id: 7, name: 'Inter', rule: FIXED } as Card
const NUBANK = {
  id: 8,
  name: 'Nubank',
  rule: { ...FIXED, closing_day: null, closing_gap: 7, gap_from: 'charge' },
} as Card
const OPEN = {
  month: '2027-01',
  closing_date: '2027-01-05',
  closing_source: 'predicted',
  due_date: '2027-01-12',
  shown_due_date: '2027-01-12',
  due_source: 'predicted',
  can_edit_closing: true,
  can_edit_due: true,
  status: 'open',
} as InvoiceSummary

// Dezembro/2026: vence sáb. 12/12, como o banco mostra, e o banco cobra seg. 14/12.
const DECEMBER = {
  ...OPEN,
  month: '2026-12',
  closing_date: '2026-12-05',
  due_date: '2026-12-14',
  shown_due_date: '2026-12-12',
} as InvoiceSummary

function renderForm(invoice: InvoiceSummary = OPEN, card: Card = CARD) {
  const onDone = vi.fn()
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InvoiceDatesForm card={card} invoice={invoice} onDone={onDone} />
    </QueryClientProvider>,
  )
  return { user, onDone }
}

const closingField = () => screen.getByLabelText('Melhor dia de compra (fechamento)')
const dueField = () => screen.getByLabelText('Vencimento')

describe('InvoiceDatesForm', () => {
  beforeEach(() => {
    vi.mocked(api.cards.saveDates).mockReset().mockResolvedValue(CARD)
    vi.mocked(api.cards.previewDates)
      .mockReset()
      .mockResolvedValue({ moved: [], open_before: '2027-01', open_after: '2027-01' })
  })

  it('o título traz as datas para conferir no app do banco', () => {
    renderForm(DECEMBER)
    expect(screen.getByRole('dialog', { name: 'Conferir datas' })).toHaveAccessibleDescription(
      'Fatura que fecha em 05/12 e vence em 12/12/2026 do Inter. Confira no app do banco.',
    )
  })

  it('na fatura fechada, o título diz "fechou em"', () => {
    renderForm({ ...DECEMBER, status: 'closed', can_edit_closing: false } as InvoiceSummary)
    expect(screen.getByRole('dialog', { name: 'Conferir datas' })).toHaveAccessibleDescription(
      'Fatura que fechou em 05/12 e vence em 12/12/2026 do Inter. Confira no app do banco.',
    )
  })

  it('a dica do vencimento só aparece quando ele não é dia útil, com as duas datas', () => {
    renderForm(DECEMBER)
    expect(
      screen.getByText(
        '12/12 não é dia útil; o banco cobra em 14/12. Pode digitar 12/12 ou 14/12, como o app do banco mostrar.',
      ),
    ).toBeInTheDocument()
  })

  it('confirma as datas mostradas com "Está certo"', async () => {
    const { user, onDone } = renderForm()
    expect(closingField()).toHaveValue('2027-01-05')
    expect(dueField()).toHaveValue('2027-01-12')
    expect(screen.queryByText(/não é dia útil/)).not.toBeInTheDocument() // 12/01 é dia útil: sem dica
    await user.click(screen.getByRole('button', { name: 'Está certo' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, {
      invoice_month: '2027-01',
      closing_date: '2027-01-05',
      due_date: '2027-01-12',
    })
    expect(api.cards.previewDates).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('no cartão que fecha N dias antes, mudar o vencimento leva o fechamento junto, até ele ser mudado à mão', () => {
    renderForm(OPEN, NUBANK)
    fireEvent.change(dueField(), { target: { value: '2027-01-14' } })
    expect(closingField()).toHaveValue('2027-01-07')
    fireEvent.change(closingField(), { target: { value: '2027-01-06' } })
    fireEvent.change(dueField(), { target: { value: '2027-01-15' } })
    expect(closingField()).toHaveValue('2027-01-06')
    expect(screen.getByRole('button', { name: 'Está certo' })).toBeDisabled()
  })

  it('no cartão que fecha N dias antes, um domingo conta da segunda da cobrança, e apagar o vencimento não mexe no fechamento', () => {
    renderForm(OPEN, NUBANK)
    fireEvent.change(dueField(), { target: { value: '2027-01-17' } }) // domingo: o banco cobra seg. 18/01
    expect(closingField()).toHaveValue('2027-01-11')
    fireEvent.change(dueField(), { target: { value: '' } })
    expect(closingField()).toHaveValue('2027-01-11')
  })

  it('lista as compras que mudam de fatura antes de salvar', async () => {
    vi.mocked(api.cards.previewDates).mockResolvedValue({
      open_before: '2027-01',
      open_after: '2027-01',
      moved: [
        {
          id: 1,
          description: 'Mercado',
          date: '2027-01-04',
          amount_cents: 12_000,
          from_month: '2027-01',
          to_month: '2027-02',
        },
      ],
    })
    const { user, onDone } = renderForm()
    fireEvent.change(closingField(), { target: { value: '2027-01-04' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    const body = { invoice_month: '2027-01', closing_date: '2027-01-04', due_date: '2027-01-12' }
    expect(api.cards.previewDates).toHaveBeenCalledWith(7, body)
    expect(await screen.findByText('1 compra muda de fatura:')).toBeInTheDocument()
    expect(plain(screen.getByText(/^Mercado 04\/01/).textContent)).toBe(
      'Mercado 04/01 (R$ 120,00) vai para a fatura de fevereiro de 2027',
    )
    expect(api.cards.saveDates).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Salvar mesmo assim' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, body)
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('salva direto quando nenhuma compra muda de fatura; no cartão de dia fixo, o fechamento fica', async () => {
    const { user, onDone } = renderForm()
    fireEvent.change(dueField(), { target: { value: '2027-01-13' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, {
      invoice_month: '2027-01',
      closing_date: '2027-01-05',
      due_date: '2027-01-13',
    })
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('na fatura fechada que vai vencer, só o vencimento', async () => {
    const closed = { ...OPEN, status: 'closed', can_edit_closing: false } as InvoiceSummary
    const { user } = renderForm(closed)
    expect(screen.queryByLabelText('Melhor dia de compra (fechamento)')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Está certo' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, { invoice_month: '2027-01', due_date: '2027-01-12' })
  })

  it('mostra no campo a mensagem do servidor', async () => {
    const message =
      'A data está a mais de 10 dias da prevista (12/01/2027). Confira a data; se o banco mudou o dia do cartão, ' +
      'mude os dias em Cartões → Editar.'
    vi.mocked(api.cards.previewDates).mockRejectedValue(
      new ApiError(422, 'Confira os campos.', { due_date: message }, 'invalid'),
    )
    const { user, onDone } = renderForm()
    fireEvent.change(dueField(), { target: { value: '2027-01-30' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(dueField()).toHaveAttribute('aria-invalid', 'true')
    expect(onDone).not.toHaveBeenCalled()
  })

  it('mostra o vencimento como o banco mostra, e o dia da cobrança não mexe no fechamento', async () => {
    const { user } = renderForm(DECEMBER, NUBANK)
    expect(dueField()).toHaveValue('2026-12-12')
    fireEvent.change(dueField(), { target: { value: '2026-12-14' } })
    expect(closingField()).toHaveValue('2026-12-05')
    fireEvent.change(dueField(), { target: { value: '2026-12-13' } })
    expect(closingField()).toHaveValue('2026-12-05')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(8, {
      invoice_month: '2026-12',
      closing_date: '2026-12-05',
      due_date: '2026-12-13',
    })
  })

  it('"Está certo" confirma o vencimento como o banco mostra', async () => {
    const { user } = renderForm(DECEMBER)
    await user.click(screen.getByRole('button', { name: 'Está certo' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, {
      invoice_month: '2026-12',
      closing_date: '2026-12-05',
      due_date: '2026-12-12',
    })
  })

  it('num feriado, o dia útil seguinte não mexe no fechamento', () => {
    const october = { ...OPEN, month: '2026-10', closing_date: '2026-10-05', due_date: '2026-10-13' }
    renderForm({ ...october, shown_due_date: '2026-10-12' } as InvoiceSummary, NUBANK)
    fireEvent.change(dueField(), { target: { value: '2026-10-13' } })
    expect(closingField()).toHaveValue('2026-10-05')
    fireEvent.change(dueField(), { target: { value: '2026-10-12' } })
    expect(closingField()).toHaveValue('2026-10-05')
  })

  it('no banco que cobra no dia útil anterior, a janela e o "Está certo" ficam na sexta da cobrança', async () => {
    const previous = { ...NUBANK, rule: { ...NUBANK.rule, due_shift: 'previous' } } as Card
    // O contrato vence sáb. 12/12; o banco mostra e cobra sex. 11/12.
    const friday = { ...DECEMBER, closing_date: '2026-12-04', due_date: '2026-12-11', shown_due_date: '2026-12-11' }
    const { user } = renderForm(friday as InvoiceSummary, previous)
    expect(dueField()).toHaveValue('2026-12-11')
    await user.click(screen.getByRole('button', { name: 'Está certo' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(8, {
      invoice_month: '2026-12',
      closing_date: '2026-12-04',
      due_date: '2026-12-11',
    })
  })

  it('na fatura fechada, mudar o vencimento não leva o fechamento junto', async () => {
    const closed = {
      ...OPEN,
      closing_date: '2027-01-08',
      closing_source: 'typed',
      due_date: '2027-01-15',
      shown_due_date: '2027-01-15',
      status: 'closed',
    } as InvoiceSummary
    const { user } = renderForm(closed, NUBANK)
    fireEvent.change(dueField(), { target: { value: '2027-01-18' } })
    expect(closingField()).toHaveValue('2027-01-08')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(api.cards.previewDates).toHaveBeenCalledWith(8, {
      invoice_month: '2027-01',
      closing_date: '2027-01-08',
      due_date: '2027-01-18',
    })
  })

  it('fora do fim de semana, o fechamento anda o mesmo que a cobrança', () => {
    renderForm(DECEMBER, NUBANK)
    fireEvent.change(dueField(), { target: { value: '2026-12-19' } }) // sábado: cobra seg. 21/12
    expect(closingField()).toHaveValue('2026-12-12')
    fireEvent.change(dueField(), { target: { value: '2026-12-21' } })
    expect(closingField()).toHaveValue('2026-12-12')
    fireEvent.change(dueField(), { target: { value: '2026-12-10' } })
    expect(closingField()).toHaveValue('2026-12-01')
  })

  it('no cartão de dia fixo, o fechamento nunca anda sozinho', () => {
    renderForm(DECEMBER)
    fireEvent.change(dueField(), { target: { value: '2026-12-21' } })
    expect(closingField()).toHaveValue('2026-12-05')
  })

  it('campo apagado pede a data, sem chamar o servidor', async () => {
    const { user } = renderForm()
    fireEvent.change(dueField(), { target: { value: '' } })
    fireEvent.change(closingField(), { target: { value: '' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Informe o vencimento.')).toBeInTheDocument()
    expect(screen.getByText('Informe o fechamento.')).toBeInTheDocument()
    expect(api.cards.previewDates).not.toHaveBeenCalled()
    expect(api.cards.saveDates).not.toHaveBeenCalled()
  })

  it('pede confirmação quando a fatura fecha agora, mesmo sem compras mudando', async () => {
    vi.mocked(api.cards.previewDates).mockResolvedValue({ moved: [], open_before: '2027-01', open_after: '2027-02' })
    const { user, onDone } = renderForm()
    fireEvent.change(closingField(), { target: { value: '2027-01-03' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    // Um fechamento de antes de hoje: as compras desde o fechamento, e não "de hoje em diante", mudam de fatura.
    expect(
      await screen.findByText(
        'A fatura de janeiro de 2027 fecha agora (03/01). As compras de 03/01 em diante vão para a de fevereiro ' +
          'de 2027. Se o dia estiver errado, dá para corrigir até o vencimento, em Conferir datas, no Início do mês ' +
          'em que ela vence.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/compras? mud/)).not.toBeInTheDocument()
    expect(api.cards.saveDates).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Salvar mesmo assim' }))
    expect(api.cards.saveDates).toHaveBeenCalledWith(7, {
      invoice_month: '2027-01',
      closing_date: '2027-01-03',
      due_date: '2027-01-12',
    })
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('avisa quando a fatura fechada volta a ficar aberta', async () => {
    vi.mocked(api.cards.previewDates).mockResolvedValue({ moved: [], open_before: '2027-02', open_after: '2027-01' })
    const closed = { ...OPEN, status: 'closed', closing_source: 'typed', closing_date: '2027-01-03' } as InvoiceSummary
    const { user } = renderForm(closed)
    fireEvent.change(closingField(), { target: { value: '2027-01-05' } })
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(
      await screen.findByText('A fatura de janeiro de 2027 volta a ficar aberta e fecha em 05/01.'),
    ).toBeInTheDocument()
    expect(api.cards.saveDates).not.toHaveBeenCalled()
  })

  describe('depois da prévia', () => {
    const preview = {
      open_before: '2027-01',
      open_after: '2027-01',
      moved: [
        {
          id: 1,
          description: 'Mercado',
          date: '2027-01-04',
          amount_cents: 100,
          from_month: '2027-01',
          to_month: '2027-02',
        },
      ],
    }
    beforeEach(() => vi.mocked(api.cards.previewDates).mockResolvedValue(preview))

    it('mexer no fechamento esconde a lista e pede nova prévia', async () => {
      const { user } = renderForm()
      fireEvent.change(closingField(), { target: { value: '2027-01-04' } })
      await user.click(screen.getByRole('button', { name: 'Salvar' }))
      expect(await screen.findByText('1 compra muda de fatura:')).toBeInTheDocument()
      fireEvent.change(closingField(), { target: { value: '2027-01-03' } })
      expect(screen.queryByText('1 compra muda de fatura:')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Salvar mesmo assim' })).not.toBeInTheDocument()
    })

    it('uma falha ao salvar mostra a mensagem e some com a lista', async () => {
      const message = 'As datas desta fatura acabaram de mudar. Confira e salve de novo.'
      vi.mocked(api.cards.saveDates).mockRejectedValue(new ApiError(409, message, {}, 'conflict'))
      const { user, onDone } = renderForm()
      fireEvent.change(closingField(), { target: { value: '2027-01-04' } })
      await user.click(screen.getByRole('button', { name: 'Salvar' }))
      await user.click(await screen.findByRole('button', { name: 'Salvar mesmo assim' }))
      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(screen.queryByText('1 compra muda de fatura:')).not.toBeInTheDocument()
      expect(onDone).not.toHaveBeenCalled()
    })
  })

  it('Cancelar e Esc fecham sem salvar', async () => {
    const { user, onDone } = renderForm()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    await user.keyboard('{Escape}')
    expect(onDone).toHaveBeenCalledTimes(2)
    expect(api.cards.saveDates).not.toHaveBeenCalled()
  })
})
