import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'

import { AppToaster } from './AppToaster'

// O e2e confere o aviso abaixo das abas só em Lançamentos; aqui, onde ele para em cada tipo de página.
const BELOW_TOP_BAR = { top: 'calc(3.5rem + 12px)', phone: 'calc(3.5rem + 8px)' }
const BELOW_TABS = {
  top: 'calc(3.5rem + 1px + 2rem + 2.875rem + 12px)',
  phone: 'calc(3.5rem + 1px + 1rem + 3.375rem + 8px)',
}

afterEach(() => {
  act(() => {
    toast.dismiss()
  })
})

describe('AppToaster', () => {
  it.each([
    ['/', BELOW_TOP_BAR],
    ['/metas', BELOW_TOP_BAR],
    ['/configuracoes', BELOW_TOP_BAR],
    ['/financas', BELOW_TABS],
    ['/lancamentos', BELOW_TABS],
    ['/faturas/7', BELOW_TABS],
  ])('em %s, o aviso rápido para logo abaixo da navegação do alto', async (path, offset) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppToaster />
      </MemoryRouter>,
    )
    act(() => {
      toast('Lançamento salvo.')
    })
    const list = (await screen.findByText('Lançamento salvo.')).closest<HTMLElement>('[data-sonner-toaster]')!
    expect(list.style.getPropertyValue('--offset-top')).toBe(offset.top)
    expect(list.style.getPropertyValue('--mobile-offset-top')).toBe(offset.phone)
  })
})
