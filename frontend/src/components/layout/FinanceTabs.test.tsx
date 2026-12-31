import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FinanceTabs } from './FinanceTabs'
import { FINANCE_TABS } from './nav-items'

function showAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <FinanceTabs />
    </MemoryRouter>,
  )
  return screen.getByRole('navigation', { name: 'Finanças' })
}

/** A parte que rola dentro da cápsula das abas. */
const scroller = (nav: HTMLElement) => nav.querySelector<HTMLElement>('.finance-tabs')!

/** O jsdom não mede nada: a parte que rola tem 300px visíveis de 900, e cada aba 100px, uma depois da outra. */
function fakeLayout() {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300)
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    const tabs = [...(this.parentElement?.children ?? [])].filter((node) => node.tagName === 'A')
    return tabs.indexOf(this) * 100
  })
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
      'Planejamento',
      'Importar',
      'Categorias',
    ])
    const open = within(nav).getByRole('link', { name: 'Lançamentos' })
    expect(open).toHaveAttribute('aria-current', 'page')
    expect(open.querySelector('[data-open]')).not.toBeNull()
    expect(links.filter((link) => link.hasAttribute('aria-current'))).toEqual([open])
    expect(within(nav).getByRole('link', { name: 'Resumo' }).querySelector('[data-open]')).toBeNull()
  })

  it('toda aba tem ícone, nome para o leitor de tela e a dica com o nome', () => {
    const nav = showAt('/planejamento')
    for (const tab of FINANCE_TABS) {
      const link = within(nav).getByRole('link', { name: tab.label })
      expect(link).toHaveAttribute('title', tab.label)
      expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    }
  })

  it('só a aba aberta mostra o nome, com a pílula atrás', () => {
    const nav = showAt('/planejamento')
    expect(within(nav).getByRole('link', { name: 'Planejamento' }).querySelector('[data-open]')).not.toBeNull()
    for (const label of ['Resumo', 'Lançamentos', 'Importar'])
      expect(within(nav).getByRole('link', { name: label }).querySelector('[data-open]')).toBeNull()
    expect(nav.querySelector('[data-pill]')).not.toBeNull()
  })

  it('/faturas/7 acende Importar', () => {
    const nav = showAt('/faturas/7')
    expect(within(nav).getByRole('link', { name: 'Importar' })).toHaveAttribute('aria-current', 'page')
  })

  it('o mês vai junto para Resumo e Planejamento, e não para Cartões', () => {
    const nav = showAt('/lancamentos?mes=2026-10')
    expect(within(nav).getByRole('link', { name: 'Resumo' })).toHaveAttribute('href', '/financas?mes=2026-10')
    expect(within(nav).getByRole('link', { name: 'Planejamento' })).toHaveAttribute('href', '/planejamento?mes=2026-10')
    expect(within(nav).getByRole('link', { name: 'Cartões' })).toHaveAttribute('href', '/cartoes')
  })

  it('ao chegar, a aba aberta já aparece centralizada, e o esmaecido acompanha a rolagem', () => {
    fakeLayout()
    const view = scroller(showAt('/fixas'))
    expect(view.scrollLeft).toBe(200)
    expect(view).toHaveAttribute('data-more-left')
    expect(view).toHaveAttribute('data-more-right')
    view.scrollLeft = 600
    fireEvent.scroll(view)
    expect(view).toHaveAttribute('data-more-left')
    expect(view).not.toHaveAttribute('data-more-right')
  })

  // A barra fica fora do bloco da página (AppLayout): trocar de aba não a monta de novo, só muda a aba aberta.
  it('ao trocar de aba, a barra rola até a aba nova', async () => {
    fakeLayout()
    const nav = showAt('/fixas')
    expect(scroller(nav).scrollLeft).toBe(200)
    await userEvent.click(within(nav).getByRole('link', { name: 'Resumo' }))
    expect(within(nav).getByRole('link', { name: 'Resumo' })).toHaveAttribute('aria-current', 'page')
    expect(scroller(nav).scrollLeft).toBe(0)
    expect(scroller(nav)).not.toHaveAttribute('data-more-left')
  })
})
