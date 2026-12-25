import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api, ApiError } from '@/lib/api'
import { todayIso } from '@/lib/dates'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Leftover } from '@/lib/types'

import { BalanceDialog } from './BalanceDialog'
import { leftover, withoutBalance } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, accountBalance: { save: vi.fn() } } }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

// formatCents separa "R$" do valor com espaço não separável.
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

/** Hoje menos `days` dias, no fuso local, como o navegador mostra. */
function daysAgo(days: number): string {
  const day = new Date()
  day.setDate(day.getDate() - days)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

function renderDialog(value: Leftover = withoutBalance(), onClose = vi.fn()) {
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BalanceDialog leftover={value} onClose={onClose} />
    </QueryClientProvider>,
  )
  return { user, onClose }
}

describe('BalanceDialog', () => {
  beforeEach(() => {
    vi.mocked(api.accountBalance.save).mockReset().mockResolvedValue(leftover())
    vi.mocked(toast.success).mockReset()
  })

  it('"-230,00" e Estou no negativo dão -R$ 230,00', async () => {
    const { user, onClose } = renderDialog()
    expect(screen.getByRole('dialog', { name: 'Informar saldo' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Valor'), '-230,00')
    expect(screen.getByLabelText('Valor')).toHaveValue('230,00')
    expect(screen.getByRole('radio', { name: 'Estou no negativo (cheque especial)' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(api.accountBalance.save).toHaveBeenCalledWith({ amount_cents: -23_000, as_of: todayIso() })
    expect(toast.success).toHaveBeenCalledWith('Saldo salvo.')
    expect(onClose).toHaveBeenCalled()
  })

  it('o sinal "−" do teclado também passa para Estou no negativo', async () => {
    const { user } = renderDialog()
    await user.type(screen.getByLabelText('Valor'), '−50')
    expect(screen.getByLabelText('Valor')).toHaveValue('50')
    expect(screen.getByRole('radio', { name: 'Estou no negativo (cheque especial)' })).toBeChecked()
  })

  it('R$ 0,00 é aceito', async () => {
    const { user } = renderDialog()
    await user.type(screen.getByLabelText('Valor'), '0,00')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(api.accountBalance.save).toHaveBeenCalledWith({ amount_cents: 0, as_of: todayIso() })
  })

  it('valor vazio pede o valor e não envia', async () => {
    const { user } = renderDialog()
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Informe o valor.')).toBeInTheDocument()
    expect(api.accountBalance.save).not.toHaveBeenCalled()
  })

  it('a data não passa de hoje nem de 60 dias atrás', () => {
    renderDialog()
    const date = screen.getByLabelText('Data do saldo')
    expect(date).toHaveValue(todayIso())
    expect(date).toHaveAttribute('max', todayIso())
    expect(date).toHaveAttribute('min', daysAgo(60))
  })

  it('mostra ao lado da data o erro que vem do servidor', async () => {
    vi.mocked(api.accountBalance.save).mockRejectedValue(
      new ApiError(422, 'A data não pode ser depois de hoje.', { as_of: 'A data não pode ser depois de hoje.' }),
    )
    const { user, onClose } = renderDialog()
    await user.type(screen.getByLabelText('Valor'), '100')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    const error = await screen.findByText('A data não pode ser depois de hoje.')
    expect(error.closest('[data-slot="field"]')).toContainElement(screen.getByLabelText('Data do saldo'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a ajuda diz o que fica dentro do saldo e que o pago depois, com a data dele, conta como saída', () => {
    renderDialog()
    expect(
      screen.getByText(
        'Some o saldo das contas de onde saem seus pagamentos, sem caixinhas e aplicações. Conta como dentro ' +
          'dele o que já estiver registrado com data até esse dia, e as fixas da lista abaixo. Se uma fatura ' +
          'desse dia já saiu da conta, marque como paga antes de salvar: o pagamento ou a despesa com a data do ' +
          'saldo que você lançar depois conta como saída.',
      ),
    ).toBeInTheDocument()
  })

  it('lista as fixas que contam como já dentro do saldo', () => {
    const value = leftover({
      balance: { amount_cents: 1_000, as_of: '2026-11-01', stale: false },
      pending_until_today: [
        { rule_id: 1, description: 'Internet', date: '2026-10-28', amount_cents: -10_000 },
        { rule_id: 2, description: 'Salário', date: '2026-11-25', amount_cents: 200_000 },
      ],
    })
    renderDialog(value)
    expect(screen.getByRole('dialog', { name: 'Atualizar saldo' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Data do saldo'), { target: { value: '2026-11-30' } })
    expect(plain(screen.getByText(/^Contam como já dentro deste saldo/).textContent)).toBe(
      'Contam como já dentro deste saldo: Salário 25/11 entrada, ↑ R$ 2.000,00.',
    )
    expect(
      screen.getByText('Se alguma ainda não aconteceu, informe o saldo de novo depois que ela acontecer.'),
    ).toBeInTheDocument()
  })

  describe('com os valores escondidos', () => {
    afterEach(() => setValuesHidden(false))

    it('a janela do saldo mostra as fixas com o valor real', () => {
      setValuesHidden(true)
      const value = leftover({
        balance: { amount_cents: 1_000, as_of: '2026-11-01', stale: false },
        pending_until_today: [{ rule_id: 2, description: 'Salário', date: '2026-11-25', amount_cents: 200_000 }],
      })
      renderDialog(value)
      fireEvent.change(screen.getByLabelText('Data do saldo'), { target: { value: '2026-11-30' } })
      expect(plain(screen.getByText(/^Contam como já dentro deste saldo/).textContent)).toBe(
        'Contam como já dentro deste saldo: Salário 25/11 entrada, ↑ R$ 2.000,00.',
      )
    })
  })
})
