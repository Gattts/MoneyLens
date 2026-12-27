/** Quanto rolar a barra de abas para a aba aberta ficar no meio, sem passar das pontas. */
export function centeredScrollLeft(
  view: { clientWidth: number; scrollWidth: number },
  tab: { offsetLeft: number; offsetWidth: number },
): number {
  const max = Math.max(0, view.scrollWidth - view.clientWidth)
  const centered = tab.offsetLeft + tab.offsetWidth / 2 - view.clientWidth / 2
  return Math.min(max, Math.max(0, centered))
}

/** De que lado ainda há abas escondidas. A folga de 1px absorve o arredondamento das medidas do navegador. */
export function edgeFades(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
): { left: boolean; right: boolean } {
  return { left: scrollLeft > 1, right: scrollLeft + clientWidth < scrollWidth - 1 }
}
