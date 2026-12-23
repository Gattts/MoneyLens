import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Button } from './button'

describe('Button', () => {
  it('afunda ao pressionar (motion-press), no lugar do deslize de 1px', () => {
    render(<Button>Salvar</Button>)
    const button = screen.getByRole('button', { name: 'Salvar' })
    expect(button).toHaveClass('motion-press')
    expect(button.className).not.toMatch(/translate-y-px/)
  })
})
