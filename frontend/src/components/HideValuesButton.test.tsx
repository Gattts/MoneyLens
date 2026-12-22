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
})
