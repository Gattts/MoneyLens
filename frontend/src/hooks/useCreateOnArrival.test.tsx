import { render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { useCreateOnArrival } from './useCreateOnArrival'

function Page({ create }: { create: () => void }) {
  useCreateOnArrival(create)
  const { pathname, search } = useLocation()
  return <output aria-label="Endereço">{pathname + search}</output>
}

function renderAt(path: string) {
  const create = vi.fn()
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <Page create={create} />
      </MemoryRouter>
    </StrictMode>,
  )
  return create
}

describe('useCreateOnArrival', () => {
  it('com nova=1 abre uma vez e limpa o endereço', () => {
    const create = renderAt('/metas?nova=1&x=2')
    expect(create).toHaveBeenCalledTimes(1)
    const where = screen.getByRole('status', { name: 'Endereço' })
    expect(where).toHaveTextContent('/metas?x=2')
    expect(where.textContent).not.toContain('nova')
  })

  it('sem nova=1 não abre', () => {
    const create = renderAt('/metas?nova=0')
    expect(create).not.toHaveBeenCalled()
  })
})
