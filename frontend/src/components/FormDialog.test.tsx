import { render, screen, waitFor } from '@testing-library/react'
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { FormDialog } from './FormDialog'

/** Um botão que abre a janela; `gone` tira o botão da tela ao fechar. */
function Opener({ returnFocus, gone = false }: { returnFocus?: boolean; gone?: boolean }) {
  const [open, setOpen] = useState(false)
  const [closed, setClosed] = useState(false)
  function change(next: boolean) {
    setOpen(next)
    if (!next) setClosed(true)
  }
  return (
    <>
      {!(gone && closed) && (
        <button type="button" onClick={() => change(true)}>
          Corrigir
        </button>
      )}
      <FormDialog open={open} onOpenChange={change} title="Novo lançamento" returnFocus={returnFocus}>
        <button type="button" onClick={() => change(false)}>
          Cancelar
        </button>
      </FormDialog>
    </>
  )
}

describe('FormDialog', () => {
  it('não fecha (nem perde o que foi digitado) com um clique fora da janela', async () => {
    const onOpenChange = vi.fn()
    render(
      <FormDialog open onOpenChange={onOpenChange} title="Novo lançamento">
        <input aria-label="Descrição" defaultValue="Conta de luz" />
      </FormDialog>,
    )
    // O modal deixa o fundo com pointer-events: none; o clique fora precisa ignorar essa checagem.
    await userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never }).click(document.body)
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(screen.getByLabelText('Descrição')).toHaveValue('Conta de luz')
  })

  it('com returnFocus, ao fechar, o foco volta para o botão que abriu a janela', async () => {
    const user = userEvent.setup()
    render(<Opener returnFocus />)
    await user.click(screen.getByRole('button', { name: 'Corrigir' }))
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Corrigir' })).toHaveFocus())
  })

  it('com returnFocus e o botão fora da tela, o foco não vai para ele', async () => {
    const user = userEvent.setup()
    render(<Opener returnFocus gone />)
    await user.click(screen.getByRole('button', { name: 'Corrigir' }))
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.body).toHaveFocus()
  })

  it('sem returnFocus, a janela fica como era: o foco não volta para o botão', async () => {
    const user = userEvent.setup()
    render(<Opener />)
    await user.click(screen.getByRole('button', { name: 'Corrigir' }))
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Corrigir' })).not.toHaveFocus()
  })

  it('fecha pelo botão de fechar', async () => {
    const onOpenChange = vi.fn()
    render(
      <FormDialog open onOpenChange={onOpenChange} title="Novo lançamento">
        <p>conteúdo</p>
      </FormDialog>,
    )
    await userEvent.click(screen.getByRole('button', { name: /close|fechar/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('com algo digitado, Esc pergunta antes de descartar', async () => {
    const onOpenChange = vi.fn()
    render(
      <FormDialog open onOpenChange={onOpenChange} title="Novo lançamento">
        <input aria-label="Descrição" />
      </FormDialog>,
    )
    await userEvent.type(screen.getByLabelText('Descrição'), 'Conta de luz')
    await userEvent.keyboard('{Escape}')
    expect(await screen.findByText('Descartar o que foi digitado?')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }))
    expect(screen.getByLabelText('Descrição')).toHaveValue('Conta de luz')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('sem nada digitado, Esc fecha direto', async () => {
    const onOpenChange = vi.fn()
    render(
      <FormDialog open onOpenChange={onOpenChange} title="Novo lançamento">
        <input aria-label="Descrição" />
      </FormDialog>,
    )
    await userEvent.keyboard('{Escape}')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
