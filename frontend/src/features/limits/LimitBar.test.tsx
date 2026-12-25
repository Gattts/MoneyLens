import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { SpendingLimit } from '@/lib/types'

import { LimitBar } from './LimitBar'

function limit(spent: number, amount: number, percent: number): SpendingLimit {
  return {
    id: 1,
    category_id: 1,
    name: 'Mercado',
    icon: '🛒',
    amount_cents: amount,
    income_percent: null,
    income_cents: null,
    no_income: false,
    spent_cents: spent,
    percent,
    p50_cents: null,
    will_exceed: false,
    active: true,
  }
}

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s/g, ' ')

describe('LimitBar', () => {
  it.each([
    { percent: 89.9, fill: 'bg-income' },
    { percent: 90, fill: 'bg-warning-fill' },
    { percent: 99.9, fill: 'bg-warning-fill' },
    { percent: 100, fill: 'bg-expense' },
  ])('teto em $percent por cento pinta a barra com $fill', ({ percent, fill }) => {
    const { container } = render(<LimitBar limit={limit(percent * 100, 10000, percent)} />)
    expect(container.querySelector('.rounded-full.bg-muted > div')).toHaveClass(fill)
  })

  it('o preenchimento cresce do zero na chegada (motion-grow)', () => {
    const { container } = render(<LimitBar limit={limit(5000, 10000, 50)} />)
    expect(container.querySelector('.rounded-full.bg-muted > div')).toHaveClass('motion-grow')
  })

  it('o percentual fica âmbar a partir de 90% e vermelho a partir de 100%', () => {
    const { rerender } = render(<LimitBar limit={limit(9500, 10000, 95)} />)
    expect(screen.getByText('95%')).toHaveClass('text-warning')
    rerender(<LimitBar limit={limit(12000, 10000, 120)} />)
    expect(screen.getByText('120%')).toHaveClass('text-expense')
  })

  it('teto mostra "ainda pode" em verde e "passou" em vermelho', () => {
    const { rerender } = render(<LimitBar limit={limit(16000, 40000, 40)} />)
    expect(text(screen.getByText(/^ainda pode/))).toBe('ainda pode entrada, ↑ R$ 240,00')
    expect(screen.getByText('R$ 240,00').parentElement).toHaveClass('text-income')
    rerender(<LimitBar limit={limit(33600, 30000, 112)} />)
    expect(text(screen.getByText(/^passou/))).toBe('passou saída, ↓ R$ 36,00')
    expect(screen.getByText('R$ 36,00').parentElement).toHaveClass('text-expense')
  })

  it('no teto exato não diz que ainda pode nem que passou com cor', () => {
    render(<LimitBar limit={limit(30000, 30000, 100)} />)
    expect(text(screen.getByText(/^ainda pode/))).toBe('ainda pode R$ 0,00')
  })
})
