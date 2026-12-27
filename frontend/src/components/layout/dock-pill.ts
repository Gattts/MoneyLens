/** As medidas de um item da barra: a largura dele agora, a do nome agora e a do nome inteiro (aberto). */
export interface PillItem {
  width: number
  labelWidth: number
  labelFullWidth: number
}

/**
 * Onde a pílula para: na posição e na largura que o item aceso terá quando a troca acabar. A conta mede o fim da troca,
 * e não o meio dela (quando um nome ainda abre e o outro ainda fecha), para a pílula e os nomes andarem juntos.
 * `start` é onde o primeiro item começa e `gap`, o espaço entre os itens. Sem item aceso, não há pílula.
 */
export function pillTarget(
  items: PillItem[],
  active: number,
  gap: number,
  start: number,
): { x: number; width: number } | null {
  if (active < 0 || active >= items.length) return null
  const final = (item: PillItem, index: number) =>
    item.width - item.labelWidth + (index === active ? item.labelFullWidth : 0)
  let x = start
  for (let index = 0; index < active; index++) x += final(items[index], index) + gap
  return { x, width: final(items[active], active) }
}
