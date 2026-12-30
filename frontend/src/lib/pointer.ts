/**
 * Tela de toque: o dedo é o ponteiro principal. Nela, o app nunca põe o foco sozinho num campo de texto, porque isso
 * abre o teclado sem pedido. Sem `matchMedia` (navegador antigo), vale o mouse.
 */
export function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false
}
