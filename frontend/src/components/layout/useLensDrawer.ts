import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

import { useAuth } from '@/features/auth/auth-context'
import { type QuickEntry, useQuickEntry } from '@/features/quick-entry/useQuickEntry'
import { type Speech, useSpeech } from '@/features/quick-entry/useSpeech'

/**
 * Onde um toque não fecha a gaveta: ela mesma (a barra, o campo, a lente e o card), os controles dos pedaços, as
 * janelas e o fundo delas (o toque ali fecha só a janela), e as confirmações, como a de descartar o que foi digitado.
 */
const INSIDE = [
  '[data-lens-drawer]',
  '[data-radix-popper-content-wrapper]',
  '[role="dialog"]',
  '[data-slot="dialog-overlay"]',
  '[role="alertdialog"]',
  '[data-slot="alert-dialog-overlay"]',
].join(', ')

export interface LensDrawer {
  open: boolean
  entry: QuickEntry
  speech: Speech
  lensRef: RefObject<HTMLButtonElement | null>
  /** Abre a gaveta; com `listen` (o segurar da lente), já começa a ouvir. */
  openDrawer: (options: { listen: boolean }) => void
  /** Fecha a gaveta: a escuta para sem ler, o card fecha e a frase fica no campo. */
  close: (options?: { focusLens?: boolean }) => void
}

/**
 * A gaveta da lente, no celular: o campo de frase na barra de baixo e o "Entendi assim" acima dela, em qualquer
 * página. Fecha com o X da lente, o Esc, um toque fora dela e a troca de página.
 */
export function useLensDrawer(): LensDrawer {
  const location = useLocation()
  const { user } = useAuth()
  const entry = useQuickEntry(user.username)
  // A frase falada vai para a leitura como a escrita.
  const speech = useSpeech((text) => entry.submit(text), user.username)
  const lensRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)

  function openDrawer({ listen }: { listen: boolean }) {
    setOpen(true)
    if (listen) speech.start({ fromHold: true })
  }

  function close(options?: { focusLens?: boolean }) {
    speech.cancel()
    // O aviso da voz aberto (a página mudou por baixo dele) fecha junto: senão o "Continuar" ouviria sem a gaveta.
    speech.dismissNotice()
    entry.dismiss()
    setOpen(false)
    // Depois da pintura, com a barra de volta: o card que tinha o foco já saiu da tela.
    if (options?.focusLens) requestAnimationFrame(() => lensRef.current?.focus())
  }

  // Os ouvintes do documento e a troca de página usam a gaveta de agora.
  const latest = useRef({ close, entry })
  useEffect(() => {
    latest.current = { close, entry }
  })

  // Mudar de página fecha (como o leque), antes de a página nova aparecer.
  const page = useRef(location.key)
  useLayoutEffect(() => {
    if (page.current === location.key) return
    page.current = location.key
    if (open) latest.current.close()
  }, [location.key, open])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Element && event.target.closest(INSIDE)) return
      latest.current.close()
    }
    // O Esc fecha de dentro para fora: quem o tratou antes (o controle do pedaço, o card, o leque, uma janela) marca o
    // evento. Com o card aberto, ele fecha o card (menos enquanto o card grava); senão, a gaveta, com o foco de volta
    // na lente.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      const current = latest.current
      if (current.entry.reading) {
        if (!current.entry.saving) current.entry.dismiss()
      } else current.close({ focusLens: true })
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return { open, entry, speech, lensRef, openDrawer, close }
}
