import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { AuthLayout } from './AuthLayout'

function renderLayout() {
  return render(
    <AuthLayout title="Entrar" subtitle="Entre para ver como está o seu mês." footer={<a href="/x">Rodapé</a>}>
      <form aria-label="Formulário" />
    </AuthLayout>,
  )
}

describe('AuthLayout', () => {
  it('a frase do painel chega inteira ao leitor de tela', () => {
    renderLayout()
    expect(screen.getByText('Cada real, visto de perto.')).toHaveClass('sr-only')
  })

  it('as palavras da frase acendem uma a uma, 300 ms entre elas', () => {
    const { container } = renderLayout()
    const words = [...container.querySelectorAll('.auth-word')]
    expect(words.map((word) => word.textContent)).toEqual(['Cada', 'real,', 'visto', 'de', 'perto.'])
    expect(words.map((word) => (word as HTMLElement).style.animationDelay)).toEqual([
      '0ms',
      '300ms',
      '600ms',
      '900ms',
      '1200ms',
    ])
    for (const word of words) expect(word).toHaveAttribute('aria-hidden', 'true')
  })

  it('o painel tem a marca e a lupa de pontos', () => {
    renderLayout()
    const panel = screen.getByRole('banner')
    expect(within(panel).getByText('MoneyLens')).toBeInTheDocument()
    expect(panel.querySelector('canvas')).toBeInTheDocument()
    // Na cor de destaque da barra: na paleta P&B, a cor da marca é a mesma do painel.
    expect(panel.querySelector('svg')).toHaveClass('text-dock-active')
  })

  it('o formulário fica no main, com o título, a linha e o rodapé', () => {
    renderLayout()
    const main = screen.getByRole('main')
    expect(within(main).getByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument()
    expect(within(main).getByText('Entre para ver como está o seu mês.')).toBeInTheDocument()
    expect(within(main).getByRole('form', { name: 'Formulário' })).toBeInTheDocument()
    expect(within(main).getByRole('link', { name: 'Rodapé' })).toBeInTheDocument()
    expect(main).toHaveClass('auth-dots')
  })

  it('o formulário entra com a animação das páginas', () => {
    renderLayout()
    expect(screen.getByRole('heading', { level: 1 }).closest('.motion-enter')).not.toBeNull()
  })
})
