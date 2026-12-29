import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FinanceTabs } from './FinanceTabs'

function showAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <FinanceTabs />
    </MemoryRouter>,
  )
  return screen.getByRole('navigation', { name: 'Finanças' })
}

afterEach(() => vi.restoreAllMocks())

describe('FinanceTabs', () => {
  it('as abas na ordem, com a aberta marcada', () => {
    const nav = showAt('/lancamentos')
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([
      'Resumo',
      'Lançamentos',
      'Cartões',
      'Fixas',
      'Previsão',
      'Tetos',
      'Anual',
      'Importar',
      'Categorias',
    ])
    const open = within(nav).getByRole('link', { name: 'Lançamentos' })
    expect(open).toHaveAttribute('aria-current', 'page')
    expect(open).toHaveClass('bg-card', 'border', 'shadow-sm')
    expect(links.filter((link) => link.hasAttribute('aria-current'))).toEqual([open])
    expect(within(nav).getByRole('link', { name: 'Resumo' })).not.toHaveClass('bg-card')
  })

  it('/faturas/7 acende Importar', () => {
    const nav = showAt('/faturas/7')
    expect(within(nav).getByRole('link', { name: 'Importar' })).toHaveAttribute('aria-current', 'page')
  })

  it('o mês vai junto para Resumo e Tetos, e não para Cartões', () => {
    const nav = showAt('/lancamentos?mes=2026-10')
    expect(within(nav).getByRole('link', { name: 'Resumo' })).toHaveAttribute('href', '/financas?mes=2026-10')
    expect(within(nav).getByRole('link', { name: 'Tetos' })).toHaveAttribute('href', '/tetos?mes=2026-10')
    expect(within(nav).getByRole('link', { name: 'Cartões' })).toHaveAttribute('href', '/cartoes')
  })

  it('ao chegar, a aba aberta já aparece centralizada, e o esmaecido acompanha a rolagem', () => {
    // O jsdom não mede nada: a barra tem 300px visíveis de 900, e cada aba 100px, uma depois da outra.
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return [...(this.parentElement?.children ?? [])].indexOf(this) * 100
    })
    const nav = showAt('/tetos')
    expect(nav.scrollLeft).toBe(400)
    expect(nav).toHaveAttribute('data-more-left')
    expect(nav).toHaveAttribute('data-more-right')
    nav.scrollLeft = 600
    fireEvent.scroll(nav)
    expect(nav).toHaveAttribute('data-more-left')
    expect(nav).not.toHaveAttribute('data-more-right')
  })

  // A barra fica fora do bloco da página (AppLayout): trocar de aba não a monta de novo, só muda a aba aberta.
  it('ao trocar de aba, a barra rola até a aba nova', async () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return [...(this.parentElement?.children ?? [])].indexOf(this) * 100
    })
    const nav = showAt('/tetos')
    expect(nav.scrollLeft).toBe(400)
    await userEvent.click(within(nav).getByRole('link', { name: 'Resumo' }))
    expect(within(nav).getByRole('link', { name: 'Resumo' })).toHaveAttribute('aria-current', 'page')
    expect(nav.scrollLeft).toBe(0)
    expect(nav).not.toHaveAttribute('data-more-left')
  })
})
