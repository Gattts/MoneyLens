import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { type Appearance, getAppearance, normalizeAppearance, setAppearance } from '@/lib/appearance'
import { keys } from '@/lib/queries'

export const SAVE_APPEARANCE_ERROR = 'Não deu para salvar a aparência. Tente de novo.'

// Uma gravação por vez, para a conta terminar com a última escolha. Um clique no meio do caminho só troca o que
// vai ser gravado em seguida; a tela já mostra a escolha na hora e não volta para as do meio.
let sending = false
let queued: Appearance | null = null
// O que a conta tem de certeza enquanto há gravação pendente: é para onde a tela volta se a última falhar.
let confirmed: Appearance | null = null

/** Aplica a aparência na hora e grava na conta; se não der, volta ao que era e avisa. */
export function useSaveAppearance(): { save: (next: Appearance) => Promise<void>; isPending: boolean } {
  const queryClient = useQueryClient()
  const [isPending, setPending] = useState(false)

  const save = useCallback(
    async (next: Appearance) => {
      confirmed ??= getAppearance()
      setAppearance(next)
      queued = next
      if (sending) return
      sending = true
      setPending(true)
      try {
        while (queued) {
          const value = queued
          queued = null
          try {
            const me = await api.auth.saveAppearance(value)
            confirmed = normalizeAppearance(me)
            // Só a última resposta vai para o cache: a do meio faria a tela voltar por um instante (AuthGate). E só com
            // alguém logado: depois do Sair, a resposta atrasada montaria o app de novo, e ele cairia em "sessão expirou".
            if (!queued && queryClient.getQueryData(keys.me)) queryClient.setQueryData(keys.me, me)
          } catch {
            if (!queued) {
              setAppearance(confirmed)
              // Depois do Sair, o pedido falha por isso mesmo: nada de aviso na tela de entrar.
              if (queryClient.getQueryData(keys.me)) toast.error(SAVE_APPEARANCE_ERROR)
            }
          }
        }
      } finally {
        sending = false
        confirmed = null
        setPending(false)
      }
    },
    [queryClient],
  )

  return { save, isPending }
}
