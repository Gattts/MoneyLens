import { useEffect, useEffectEvent, useRef } from 'react'
import { useSearchParams } from 'react-router'

/**
 * Abre a janela de criação quando a página chega com ?nova=1 (os atalhos da lente) e tira o parâmetro do endereço na
 * hora, sem nova entrada no histórico: recarregar ou voltar no navegador não abre a janela de novo. O ref segura a
 * segunda execução do efeito que o StrictMode faz em desenvolvimento.
 */
export function useCreateOnArrival(create: () => void): void {
  const [params, setParams] = useSearchParams()
  const arriving = params.get('nova') === '1'
  const handled = useRef(false)
  const arrive = useEffectEvent(() => {
    create()
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.delete('nova')
        return next
      },
      { replace: true },
    )
  })
  useEffect(() => {
    if (!arriving) {
      handled.current = false
      return
    }
    if (handled.current) return
    handled.current = true
    arrive()
  }, [arriving])
}
