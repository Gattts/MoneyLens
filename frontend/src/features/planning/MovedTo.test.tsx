import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { describe, expect, it } from 'vitest'

import { MovedTo } from './MovedTo'

function Where() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output aria-label="Endereço">{`${location.pathname}${location.search}${location.hash}`}</output>
      <button type="button" onClick={() => void navigate(-1)}>
        Voltar
      </button>
    </>
  )
}

function renderAt(entries: string[], index = entries.length - 1) {
  render(
    <MemoryRouter initialEntries={entries} initialIndex={index}>
      <Routes>
        <Route path="tetos" element={<MovedTo section="tetos" />} />
        <Route path="previsao" element={<MovedTo section="previsao" />} />
        <Route path="anual" element={<MovedTo section="anual" />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('MovedTo', () => {
  it.each([
    ['/tetos?mes=2026-10', '/planejamento?mes=2026-10#tetos'],
    ['/previsao', '/planejamento#previsao'],
    ['/anual?ano=2025', '/planejamento?ano=2025#anual'],
    ['/TETOS/?mes=2026-10', '/planejamento?mes=2026-10#tetos'],
  ])('%s leva a %s', (from, to) => {
    renderAt([from])
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(to)
  })

  it('troca o endereço sem um passo a mais no Voltar', async () => {
    renderAt(['/financas', '/tetos'])
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('/planejamento#tetos')
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('/financas')
  })
})
