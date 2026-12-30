import { FileTextIcon, type LucideIcon, PencilLineIcon, RepeatIcon, TargetIcon, WalletCardsIcon } from 'lucide-react'

/**
 * O leque em volta da lente: raio em px e ângulos em graus (0° à direita, 90° no alto). No computador o círculo começa
 * no alto à esquerda, passa por cima da lente e desce pela direita; no celular, com a lente no canto direito, vai da
 * esquerda até o alto, sem sair da tela.
 */
export const FAN_LAYOUTS = {
  computador: { radius: 96, startDeg: 140, stepDeg: 38 },
  /**
   * Com o 5º atalho (Pagar fatura), o círculo cresce e o passo diminui, de 140° a 0°. No círculo de 4, o 5º desceria
   * a -12°: o rótulo dele passaria da borda de baixo da tela (a lente fica a 55px dela) e encostaria no do Meta.
   */
  computadorCinco: { radius: 116, startDeg: 140, stepDeg: 35 },
  celular: { radius: 122, startDeg: 148, stepDeg: 23 },
} as const

/** Posição de cada atalho a partir do centro da lente, em px, com y para baixo (como no CSS). */
export function fanPoints(count: number, layout: 'computador' | 'celular'): { x: number; y: number }[] {
  const { radius, startDeg, stepDeg } = FAN_LAYOUTS[layout === 'computador' && count > 4 ? 'computadorCinco' : layout]
  return Array.from({ length: count }, (_, index) => {
    const theta = ((startDeg - index * stepDeg) * Math.PI) / 180
    return { x: radius * Math.cos(theta), y: -radius * Math.sin(theta) }
  })
}

/** Metade do círculo de um atalho (44px), e a folga mínima entre o atalho e a borda da tela. */
const ITEM_HALF = 22
const EDGE = 8

/**
 * Quanto o leque desliza para a esquerda (≤ 0) para o atalho mais à direita ficar a 8px da borda. No celular, a lente
 * fica no fim da barra centralizada: numa tela estreita ou com letra grande, a ponta do leque passaria da borda.
 */
export function fanShiftX(lensCenterX: number, viewportWidth: number, points: { x: number }[]): number {
  const rightmost = Math.max(...points.map(({ x }) => x)) + ITEM_HALF
  const overflow = lensCenterX + rightmost - (viewportWidth - EDGE)
  return overflow > 0 ? -overflow : 0
}

export interface FanShortcut {
  id: 'lancamento' | 'fixa' | 'fatura' | 'meta' | 'pagar'
  label: string
  icon: LucideIcon
  /** Para onde leva; sem destino, o atalho abre uma janela ali mesmo (o novo lançamento ou o "Pagar fatura"). */
  to?: string
}

export const FAN_SHORTCUTS: readonly FanShortcut[] = [
  { id: 'lancamento', label: 'Lançamento', icon: PencilLineIcon },
  { id: 'fixa', label: 'Fixa', icon: RepeatIcon, to: '/fixas?nova=1' },
  { id: 'fatura', label: 'Importar', icon: FileTextIcon, to: '/faturas' },
  { id: 'meta', label: 'Meta', icon: TargetIcon, to: '/metas?nova=1' },
]

/** O 5º atalho, só no computador e para quem tem cartão: abre o "Pagar fatura" ali mesmo. */
export const PAY_SHORTCUT: FanShortcut = { id: 'pagar', label: 'Pagar fatura', icon: WalletCardsIcon }
