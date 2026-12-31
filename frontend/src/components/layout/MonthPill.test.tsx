import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'

import { addMonths, currentMonth } from '@/lib/dates'

import { MonthPill } from './MonthPill'

function Search() {
  return <output aria-label="Endereço">{useLocation().search}</output>
}

function renderPill(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <MonthPill />
      <Search />
    </MemoryRouter>,
  )
}

describe('MonthPill', () => {
  it.each([
    ['2026-12', 'Dez. 2026'],
    ['2027-05', 'Maio 2027'],
  ])('no celular, %s aparece abreviado, com ponto: %s', (month, label) => {
    renderPill(`/planejamento?mes=${month}`)
    expect(screen.getByText(label)).toHaveAttribute('aria-hidden', 'true')
  })

  it('mostra o mês do endereço', () => {
    renderPill('/planejamento?mes=2026-10')
    expect(screen.getByRole('group', { name: 'Escolher mês' })).toHaveTextContent('Outubro de 2026')
  })

  it('o próximo mês troca só o mes= e mantém o resto do endereço', async () => {
    renderPill('/planejamento?mes=2026-10&x=1')
    await userEvent.click(screen.getByRole('button', { name: 'Próximo mês' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('?mes=2026-11&x=1')
    expect(screen.getByRole('group', { name: 'Escolher mês' })).toHaveTextContent('Novembro de 2026')
  })

  it('o mês anterior volta um mês', async () => {
    renderPill('/planejamento?mes=2026-10&x=1')
    await userEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('?mes=2026-09&x=1')
  })

  it('"Mês atual" só aparece fora do mês atual, e volta para ele', async () => {
    renderPill(`/?mes=${currentMonth()}`)
    expect(screen.queryByRole('button', { name: 'Mês atual' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(`?mes=${addMonths(currentMonth(), -1)}`)
    await userEvent.click(screen.getByRole('button', { name: 'Mês atual' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(`?mes=${currentMonth()}`)
    expect(screen.queryByRole('button', { name: 'Mês atual' })).not.toBeInTheDocument()
  })
})
