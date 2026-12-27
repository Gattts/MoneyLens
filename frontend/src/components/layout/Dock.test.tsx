import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'

import { Dock } from './Dock'

function showAt(path: string) {
  const { container } = render(
    <MemoryRouter initialEntries={[path]}>
      <Dock />
    </MemoryRouter>,
  )
  return { dock: screen.getByRole('navigation', { name: 'Principal' }), container }
}

describe('Dock', () => {
  it('todos os itens têm nome acessível, e só o aceso tem aria-current', () => {
    const { dock } = showAt('/financas')
    const links = within(dock).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Hoje', 'Finanças', 'Metas'])
    for (const name of ['Hoje', 'Finanças', 'Metas'])
      expect(within(dock).getByRole('link', { name })).toBeInTheDocument()
    expect(links.filter((link) => link.getAttribute('aria-current') === 'page')).toEqual([
      within(dock).getByRole('link', { name: 'Finanças' }),
    ])
  })

  it('só o nome do item aceso fica aberto', () => {
    const { dock } = showAt('/financas')
    const open = dock.querySelectorAll('[data-open]')
    expect(open).toHaveLength(1)
    expect(within(dock).getByRole('link', { name: 'Finanças' })).toContainElement(open[0] as HTMLElement)
    for (const name of ['Hoje', 'Metas']) {
      const label = within(dock).getByRole('link', { name }).querySelector<HTMLElement>('span[style]')
      expect(label).toHaveStyle({ width: '0px' })
    }
  })

  it('o item aceso usa a cor de cima da pílula; os outros, a da barra', () => {
    const { dock } = showAt('/metas')
    expect(within(dock).getByRole('link', { name: 'Metas' })).toHaveClass('text-dock-pill-foreground')
    expect(within(dock).getByRole('link', { name: 'Hoje' })).toHaveClass('text-dock-foreground')
    expect(within(dock).getByRole('link', { name: 'Hoje' })).not.toHaveClass('text-dock-pill-foreground')
  })

  it('a pílula fica atrás dos itens, fora do leitor de tela', () => {
    const { dock } = showAt('/')
    const pill = dock.querySelector('[data-pill]')
    expect(pill).toHaveAttribute('aria-hidden', 'true')
    expect(pill).not.toHaveClass('hidden')
  })

  it('em Configurações nada acende e a pílula some', () => {
    const { dock } = showAt('/configuracoes')
    expect(dock.querySelector('[data-pill]')).toHaveClass('hidden')
    expect(
      within(dock)
        .getAllByRole('link')
        .filter((link) => link.hasAttribute('aria-current')),
    ).toEqual([])
    expect(dock.querySelectorAll('[data-open]')).toHaveLength(0)
  })

  it('não existe mais o Mais', () => {
    showAt('/')
    expect(screen.queryByRole('button', { name: 'Mais' })).not.toBeInTheDocument()
  })
})
