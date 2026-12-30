import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  const viewport = window.visualViewport
  if (!viewport) return () => {}
  // O Safari do iPhone também rola a área visível para mostrar o campo acima do teclado: o deslocamento conta.
  viewport.addEventListener('resize', onChange)
  viewport.addEventListener('scroll', onChange)
  return () => {
    viewport.removeEventListener('resize', onChange)
    viewport.removeEventListener('scroll', onChange)
  }
}

function measure() {
  const viewport = window.visualViewport
  return viewport ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)) : 0
}

const ignore = () => () => {}
const none = () => 0

/**
 * Quanto o teclado do celular tira de baixo da tela, em px: a gaveta da lente sobe isso para o campo e o card ficarem
 * acima dele. A meta de viewport fica como está, para a barra não subir com o teclado em todas as páginas. Inativo
 * (gaveta fechada) ou sem `VisualViewport`, é 0.
 */
export function useKeyboardInset(active: boolean): number {
  return useSyncExternalStore(active ? subscribe : ignore, active ? measure : none, none)
}
