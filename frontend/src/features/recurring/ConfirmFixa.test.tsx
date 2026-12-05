import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { addDays, todayIso } from '@/lib/dates'

import { ConfirmFixa } from './ConfirmFixa'

const yesterday = addDays(todayIso(), -1)

describe('ConfirmFixa', () => {
  it('a fixa de hoje ou de depois confirma direto, sem data', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<ConfirmFixa name="Internet" scheduled={todayIso()} kind="expense" onConfirm={onConfirm} />)
    await user.click(screen.getByRole('button', { name: 'Confirmar Internet' }))
    expect(onConfirm).toHaveBeenCalledWith(undefined)
    expect(screen.queryByLabelText('Dia em que o dinheiro saiu')).not.toBeInTheDocument()
  })

  it('a vencida pede o dia em que o dinheiro entrou, com hoje marcado', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<ConfirmFixa name="Salário" scheduled={yesterday} kind="income" onConfirm={onConfirm} />)
    await user.click(screen.getByRole('button', { name: 'Confirmar Salário' }))
    expect(onConfirm).not.toHaveBeenCalled()
    const day = screen.getByLabelText('Dia em que o dinheiro entrou')
    expect(day).toHaveValue(todayIso())
    expect(day).toHaveAttribute('max', todayIso())
    await user.click(screen.getByRole('button', { name: 'Confirmar Salário' }))
    expect(onConfirm).toHaveBeenCalledWith(todayIso())
  })

  it('a vencida confirma com o dia escolhido, e Cancelar volta ao botão', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<ConfirmFixa name="Aluguel" scheduled={yesterday} kind="expense" onConfirm={onConfirm} />)
    await user.click(screen.getByRole('button', { name: 'Confirmar Aluguel' }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByLabelText('Dia em que o dinheiro saiu')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar Aluguel' }))
    fireEvent.change(screen.getByLabelText('Dia em que o dinheiro saiu'), { target: { value: yesterday } })
    await user.click(screen.getByRole('button', { name: 'Confirmar Aluguel' }))
    expect(onConfirm).toHaveBeenCalledWith(yesterday)
  })

  it('não confirma sem dia nem com dia depois de hoje', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<ConfirmFixa name="Aluguel" scheduled={yesterday} kind="expense" onConfirm={onConfirm} />)
    await user.click(screen.getByRole('button', { name: 'Confirmar Aluguel' }))
    const day = screen.getByLabelText('Dia em que o dinheiro saiu')
    fireEvent.change(day, { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Confirmar Aluguel' })).toBeDisabled()
    fireEvent.change(day, { target: { value: addDays(todayIso(), 1) } })
    expect(screen.getByRole('button', { name: 'Confirmar Aluguel' })).toBeDisabled()
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
