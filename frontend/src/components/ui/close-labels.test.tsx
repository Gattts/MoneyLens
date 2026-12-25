import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from './dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './sheet'
import { Toaster } from './sonner'

// O leitor de tela ouve o app em português: nada de "Close" nem "Notifications" vindos das bibliotecas.

describe('os rótulos em português', () => {
  it('o X de uma janela se chama "Fechar", e o botão do rodapé também', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Novo lançamento</DialogTitle>
          <DialogDescription>Registre uma entrada ou uma saída.</DialogDescription>
          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>,
    )
    expect(screen.getAllByRole('button', { name: 'Fechar' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
  })

  it('o X de uma folha se chama "Fechar"', () => {
    render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Mais</SheetTitle>
          <SheetDescription>As outras páginas do app.</SheetDescription>
        </SheetContent>
      </Sheet>,
    )
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeInTheDocument()
  })

  it('a região dos avisos rápidos se chama "Avisos rápidos"', () => {
    render(<Toaster />)
    expect(screen.getByRole('region', { name: /^Avisos rápidos/ })).toBeInTheDocument()
  })
})
