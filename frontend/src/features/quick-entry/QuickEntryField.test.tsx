import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { QuickEntryField } from './QuickEntryField'
import type { QuickEntry } from './useQuickEntry'

function entryOf(changes: Partial<QuickEntry> = {}): QuickEntry {
  return {
    text: '',
    setText: vi.fn(),
    status: 'idle',
    reading: null,
    readingId: 0,
    submit: vi.fn(),
    retry: vi.fn(),
    dismiss: vi.fn(),
    clear: vi.fn(),
    ...changes,
  }
}

const field = () => screen.getByRole('textbox', { name: 'Lançar com uma frase' })
const send = () => screen.getByRole('button', { name: 'Enviar' })

describe('QuickEntryField', () => {
  it('o campo tem o nome, o exemplo, a tecla de enviar e o limite de 200 letras', () => {
    const ref = createRef<HTMLInputElement>()
    render(<QuickEntryField entry={entryOf()} variant="today" inputRef={ref} />)
    expect(field()).toHaveAttribute('placeholder', 'gastei 32 no almoço')
    expect(field()).toHaveAttribute('enterkeyhint', 'send')
    expect(field()).toHaveAttribute('maxlength', '200')
    expect(field()).toHaveAttribute('autocomplete', 'off')
    expect(ref.current).toBe(field())
  })

  it('na Hoje, o formulário leva a marca e a cor dos atalhos', () => {
    render(<QuickEntryField entry={entryOf()} variant="today" />)
    const form = field().closest('form')
    expect(form).toHaveAttribute('data-quick-entry')
    expect(form).toHaveClass('today-chip')
  })

  it('digitar passa o texto adiante, e o Enter manda a frase do campo', async () => {
    const user = userEvent.setup()
    const entry = entryOf({ text: 'almoço 3' })
    render(<QuickEntryField entry={entry} variant="today" />)
    await user.type(field(), '2')
    expect(entry.setText).toHaveBeenCalledWith('almoço 32')
    await user.keyboard('{Enter}')
    expect(entry.submit).toHaveBeenCalledTimes(1)
    expect(entry.submit).toHaveBeenCalledWith()
  })

  it('"Enviar" fica desligado com o campo vazio ou só com espaços', async () => {
    const entry = entryOf({ text: '   ' })
    const { rerender } = render(<QuickEntryField entry={entryOf()} variant="today" />)
    expect(send()).toBeDisabled()
    rerender(<QuickEntryField entry={entry} variant="today" />)
    expect(send()).toBeDisabled()
    await userEvent.setup().type(field(), '{Enter}')
    expect(entry.submit).not.toHaveBeenCalled()
    rerender(<QuickEntryField entry={entryOf({ text: 'almoço 32' })} variant="today" />)
    expect(send()).toBeEnabled()
  })

  it('enquanto lê, "Enviar" fica ocupado', () => {
    const { rerender } = render(<QuickEntryField entry={entryOf({ text: 'almoço 32' })} variant="today" />)
    expect(send()).not.toHaveAttribute('aria-busy')
    rerender(<QuickEntryField entry={entryOf({ text: 'almoço 32', status: 'reading' })} variant="today" />)
    expect(send()).toHaveAttribute('aria-busy', 'true')
  })

  it('na falha, o aviso e o "Tentar de novo"', async () => {
    const entry = entryOf({ text: 'almoço 32', status: 'failed' })
    render(<QuickEntryField entry={entry} variant="today" />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Não consegui ler a frase agora.')
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Tentar de novo' }))
    expect(entry.retry).toHaveBeenCalledTimes(1)
  })
})
