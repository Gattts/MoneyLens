import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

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
  afterEach(() => vi.restoreAllMocks())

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

  it('cada item mostra o nome numa dica ao passar o mouse, mesmo com o nome fechado', () => {
    const { dock } = showAt('/')
    expect(
      within(dock)
        .getAllByRole('link')
        .map((link) => link.getAttribute('title')),
    ).toEqual(['Hoje', 'Finanças', 'Metas'])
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

  // O jsdom mede 0 em tudo: com isso, o teste acima passaria até com todos os nomes abertos. Aqui cada nome mede 40px.
  it('o nome aceso abre com a largura medida, e os outros ficam fechados', () => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const style = real(element, pseudo)
      if (!(element instanceof HTMLElement) || !element.classList.contains('whitespace-nowrap')) return style
      return new Proxy(style, {
        get: (target, key) => {
          if (key === 'width') return '40px'
          const value: unknown = Reflect.get(target, key, target)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    })
    const { dock } = showAt('/financas')
    const label = (name: string) => within(dock).getByRole('link', { name }).querySelector<HTMLElement>('span[style]')!
    expect(label('Finanças')).toHaveStyle({ width: '40px' })
    expect(label('Hoje')).toHaveStyle({ width: '0px' })
    expect(label('Metas')).toHaveStyle({ width: '0px' })
  })

  it('o item aceso usa a cor de cima da pílula; os outros, a da barra', () => {
    const { dock } = showAt('/metas')
    expect(within(dock).getByRole('link', { name: 'Metas' })).toHaveClass('text-dock-pill-foreground')
    expect(within(dock).getByRole('link', { name: 'Hoje' })).toHaveClass('text-dock-foreground')
    expect(within(dock).getByRole('link', { name: 'Hoje' })).not.toHaveClass('text-dock-pill-foreground')
  })

  it('a pílula fica fora do leitor de tela e aparece quando um item acende', () => {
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

function showDrawer(inset = 0) {
  render(
    <MemoryRouter initialEntries={['/lancamentos']}>
      <Dock drawer={{ field: <input aria-label="Frase" />, card: <p>O card</p>, inset }}>
        <button type="button">Criar</button>
      </Dock>
    </MemoryRouter>,
  )
  return { field: screen.getByRole('textbox', { name: 'Frase' }), lens: screen.getByRole('button', { name: 'Criar' }) }
}

describe('Dock: a gaveta da lente', () => {
  it('o campo fica no lugar dos itens, e a lente continua ao lado dele', () => {
    const { field, lens } = showDrawer()
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument()
    expect(field.compareDocumentPosition(lens) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('o campo fica numa pílula com as cores da barra', () => {
    const { field } = showDrawer()
    expect(field.parentElement).toHaveClass('flex-1', 'max-md:bg-dock', 'max-md:border-dock-border')
  })

  it('o card fica acima da barra, fora da pílula do campo, numa caixa que rola', () => {
    const { field } = showDrawer()
    const box = screen.getByText('O card').parentElement
    expect(box).toHaveClass('bottom-full', 'max-h-[50dvh]', 'overflow-y-auto')
    // A caixa rola e cortaria a sombra do card: a sombra é dela.
    expect(box).toHaveClass('rounded-2xl', 'shadow-lg')
    expect(box?.contains(field)).toBe(false)
  })

  it('a raiz marca a gaveta (um toque dentro dela não a fecha), na camada da barra, e sobe com o teclado', () => {
    const { field } = showDrawer(300)
    const root = field.closest<HTMLElement>('[data-lens-drawer]')
    expect(root).toHaveClass('z-40')
    expect(root?.style.getPropertyValue('--keyboard-inset')).toBe('300px')
  })

  it('sem a gaveta, a raiz não é a gaveta e os itens estão lá', () => {
    const { container } = showAt('/lancamentos')
    expect(container.querySelector('[data-lens-drawer]')).toBeNull()
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument()
  })
})
