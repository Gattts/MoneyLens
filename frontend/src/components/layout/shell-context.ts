import { useOutletContext } from 'react-router'

/** O que o layout conta às páginas, pelo `Outlet`. */
export interface ShellContext {
  /** A gaveta da lente (só no celular) está aberta. */
  lensDrawerOpen: boolean
}

/**
 * Se a gaveta da lente está aberta: a página esconde o que ela repete (na Hoje, o campo de frase e o card), sem
 * desmontar, e tudo volta como estava quando ela fecha. Fora do layout (nos testes de uma página só), fechada.
 */
export function useLensDrawerOpen(): boolean {
  return useOutletContext<ShellContext | null>()?.lensDrawerOpen ?? false
}
