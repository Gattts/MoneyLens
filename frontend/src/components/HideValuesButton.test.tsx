import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { setValuesHidden, useValuesHidden } from '@/lib/hidden-values'
import { formatCents } from '@/lib/money'

import { HideValuesButton } from './HideValuesButton'

afterEach(() => setValuesHidden(false))

describe('HideValuesButton', () => {
  it('o olho esconde e mostra, e a tela se redesenha', async () => {
    const user = userEvent.setup()
    function Value() {
      return <span>{formatCents(5000)}</span>
    }
    function Root() {
      useValuesHidden()
      return (
        <>
          <HideValuesButton />
          <Value />
        </>
      )
    }
    render(<Root />)
    await user.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    expect(screen.getByText('R$ •••••')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mostrar valores' })).not.toHaveAttribute('aria-pressed')
    await user.click(screen.getByRole('button', { name: 'Mostrar valores' }))
    expect(screen.getByText('R$ 50,00')).toBeInTheDocument()
  })

  it('os dois ícones ficam no botão e só um aparece, para cruzarem na troca', async () => {
    const user = userEvent.setup()
    render(<HideValuesButton />)
    const button = screen.getByRole('button', { name: 'Ocultar valores' })
    expect(button.querySelectorAll('svg')).toHaveLength(2)
    expect(button.querySelector('[data-shown="true"]')).toHaveClass('lucide-eye')
    expect(button.querySelector('[data-shown="false"]')).toHaveClass('lucide-eye-off')
    await user.click(button)
    expect(button.querySelector('[data-shown="true"]')).toHaveClass('lucide-eye-off')
  })
})
