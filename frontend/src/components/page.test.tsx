import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Chip, PageHeader } from './page'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T12:00:00'))
})
afterEach(() => vi.useRealTimers())

describe('PageHeader', () => {
  it('o h1 é o nome da página, e o mês fica no rótulo', () => {
    render(<PageHeader title="Lançamentos" month="2026-12" sentence="Frase." />)
    expect(screen.getByRole('heading', { level: 1, name: 'Lançamentos' })).toBeInTheDocument()
    expect(screen.getByText('· dezembro')).toBeInTheDocument()
    expect(screen.getByText('Frase.')).toBeInTheDocument()
  })

  it('com frase, a descrição some', () => {
    render(<PageHeader title="Lançamentos" sentence="Frase." description="Tudo o que entrou e saiu no mês." />)
    expect(screen.queryByText('Tudo o que entrou e saiu no mês.')).not.toBeInTheDocument()
  })

  it('sem frase, fica o título simples com a descrição', () => {
    render(<PageHeader title="Categorias" description="Como cada gasto é agrupado." />)
    expect(screen.getByRole('heading', { level: 1, name: 'Categorias' })).toBeInTheDocument()
    expect(screen.getByText('Como cada gasto é agrupado.')).toBeInTheDocument()
  })

  it('com level 2 e headingId, o título é um h2 com esse id e foco pelo código', () => {
    render(<PageHeader title="Tetos" month="2026-12" sentence="Frase." level={2} headingId="tetos-titulo" />)
    const heading = screen.getByRole('heading', { level: 2, name: 'Tetos' })
    expect(heading).toHaveAttribute('id', 'tetos-titulo')
    expect(heading).toHaveAttribute('tabindex', '-1')
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })

  // O título só recebe o foco pelo código (na chegada pelo #): com ou sem a frase (a seção em erro fica sem ela), ele
  // não ganha o anel de foco. Um título sem headingId não muda.
  it.each([
    ['com a frase', 'Frase.'],
    ['sem a frase', undefined],
  ])('com headingId, %s, o título fica sem o anel de foco', (_, sentence) => {
    render(<PageHeader title="Previsão" sentence={sentence} level={2} headingId="previsao-titulo" />)
    expect(screen.getByRole('heading', { level: 2, name: 'Previsão' })).toHaveClass('outline-none')
  })

  it('sem headingId, o título não recebe o foco nem perde o anel', () => {
    render(<PageHeader title="Lançamentos" sentence="Frase." />)
    const heading = screen.getByRole('heading', { level: 1, name: 'Lançamentos' })
    expect(heading).not.toHaveAttribute('tabindex')
    expect(heading).not.toHaveClass('outline-none')
  })

  it('mês de outro ano mostra o ano', () => {
    render(<PageHeader title="Lançamentos" month="2025-12" sentence="Frase." />)
    expect(screen.getByText('· dezembro de 2025')).toBeInTheDocument()
  })

  it('os chips ficam logo abaixo da frase', () => {
    render(
      <PageHeader
        title="Lançamentos"
        sentence="Frase."
        chips={
          <>
            <Chip>Entrou</Chip>
            <Chip tone="warning">Perto</Chip>
          </>
        }
      />,
    )
    expect(screen.getByText('Entrou')).toBeInTheDocument()
    expect(screen.getByText('Perto')).toHaveClass('text-warning')
  })
})
