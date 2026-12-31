import { type ReactNode, type RefObject, useRef, useState } from 'react'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface FormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  /**
   * Ao fechar, o foco volta para o que estava focado quando a janela abriu, se ainda estiver na tela. Sem isso, a
   * janela aberta por fora (sem gatilho do Radix) deixa o foco no começo da página.
   */
  returnFocus?: boolean
  /**
   * Ao fechar, o foco volta a este elemento, se ele ainda estiver na tela; se ele saiu, volta a quem tinha o foco quando
   * a janela abriu, como no `returnFocus`. É para quem guarda o botão tocado: no Safari, o toque não foca o botão, e o
   * que tinha o foco quando a janela abriu é o `body`.
   */
  returnFocusTo?: RefObject<HTMLElement | null>
  children: ReactNode
}

/**
 * Janela para formulários. Clique fora não fecha, e Esc ou o "X" perguntam antes de descartar o que foi
 * digitado. Os botões Cancelar e Salvar dos formulários fecham direto (são escolhas explícitas).
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  returnFocus,
  returnFocusTo,
  children,
}: FormDialogProps) {
  const edited = useRef(false)
  /** O que tinha o foco quando a janela abriu. */
  const opener = useRef<HTMLElement | null>(null)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)

  function requestClose() {
    if (edited.current) setConfirmingDiscard(true)
    else onOpenChange(false)
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : requestClose())}>
        <DialogContent
          className="max-h-[90svh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg"
          onOpenAutoFocus={() => {
            edited.current = false
            // Aqui o foco ainda não entrou na janela.
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          }}
          onCloseAutoFocus={(event) => {
            const chosen = returnFocusTo?.current
            const target = chosen?.isConnected ? chosen : opener.current
            opener.current = null
            if (!(returnFocus || returnFocusTo) || !target?.isConnected) return
            event.preventDefault()
            target.focus()
          }}
          onInput={() => {
            edited.current = true
          }}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? (
              <DialogDescription>{description}</DialogDescription>
            ) : (
              <DialogDescription className="sr-only">{title}</DialogDescription>
            )}
          </DialogHeader>
          {children}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmingDiscard}
        onOpenChange={setConfirmingDiscard}
        title="Descartar o que foi digitado?"
        description="As informações deste formulário ainda não foram salvas."
        cancelLabel="Continuar editando"
        actions={[
          {
            label: 'Descartar',
            destructive: true,
            onConfirm: () => {
              setConfirmingDiscard(false)
              onOpenChange(false)
            },
          },
        ]}
      />
    </>
  )
}
