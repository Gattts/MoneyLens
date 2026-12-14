import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Card } from '@/lib/types'

import { CardForm } from './CardForm'

describe('CardForm', () => {
  it('valida dias do mês e limite', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<CardForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await user.type(screen.getByLabelText('Nome do cartão'), 'Nubank')
    await user.type(screen.getByLabelText('Limite'), 'muito')
    await user.type(screen.getByLabelText('Dia do fechamento'), '0')
    await user.type(screen.getByLabelText('Dia do vencimento'), '40')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Valor inválido. Exemplo: 1.234,56')).toBeInTheDocument()
    expect(screen.getAllByText('Use um dia de 1 a 31.')).toHaveLength(2)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('aceita limite zero e envia em centavos', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(<CardForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await user.type(screen.getByLabelText('Nome do cartão'), 'Nubank')
    await user.type(screen.getByLabelText('Limite'), '0')
    await user.type(screen.getByLabelText('Dia do fechamento'), '29')
    await user.type(screen.getByLabelText('Dia do vencimento'), '7')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Nubank',
      limit_cents: 0,
      closing_day: 29,
      due_day: 7,
      archived: false,
      paid_by_other: false,
    })
  })

  it('marca o cartão cuja fatura é de outra pessoa', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(<CardForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await user.type(screen.getByLabelText('Nome do cartão'), 'PicPay')
    await user.type(screen.getByLabelText('Limite'), '1.000')
    await user.type(screen.getByLabelText('Dia do fechamento'), '26')
    await user.type(screen.getByLabelText('Dia do vencimento'), '5')
    await user.click(screen.getByLabelText('A fatura é de outra pessoa; eu mando a minha parte'))
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ name: 'PicPay', paid_by_other: true }))
  })

  it('um cartão de outra pessoa abre com a opção marcada', () => {
    const card = { name: 'PicPay', limit_cents: 0, closing_day: 26, due_day: 5, paid_by_other: true } as Card
    render(<CardForm initial={card} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('A fatura é de outra pessoa; eu mando a minha parte')).toBeChecked()
  })

  it('a ajuda diz como registrar a parte mandada, e não como despesa', () => {
    render(<CardForm onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('A fatura é de outra pessoa; eu mando a minha parte')).toHaveAccessibleDescription(
      'Lance só as suas compras. Quando mandar a sua parte, registre em Cartões → Ver faturas → Antecipar ' +
        'pagamento (ou Marcar como paga), e não como despesa. O pagamento que quem é dono do cartão faz ao ' +
        'banco não conta como seu.',
    )
  })

  it('mostra a regra aprendida quando ela é outra', () => {
    const card = {
      id: 3,
      name: 'Inter',
      limit_cents: 0,
      closing_day: 5,
      due_day: 12,
      archived: false,
      paid_by_other: false,
      rule: { due_day: 13, due_offset: 0, due_shift: 'next', closing_day: 6, closing_gap: null, gap_from: null },
      rule_learned: true,
    } as Card
    render(<CardForm initial={card} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(
      screen.getByText(
        'O app aprendeu: fecha dia 6 e vence dia 13 (ou no dia útil seguinte). Não precisa mudar os dias aqui; ' +
          'mude só se o banco mudou o cartão (aí o app recomeça a aprender).',
      ),
    ).toBeInTheDocument()
  })

  it('sem regra aprendida, não fala de regra', () => {
    const card = { id: 3, name: 'Inter', limit_cents: 0, closing_day: 5, due_day: 12, rule_learned: false } as Card
    render(<CardForm initial={card} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.queryByText(/aprendeu/)).not.toBeInTheDocument()
  })
})
