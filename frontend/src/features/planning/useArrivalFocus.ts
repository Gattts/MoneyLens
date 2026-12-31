import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

import { PLANNING_SECTIONS, type PlanningSection } from './sections'

const isSection = (name: string): name is PlanningSection => (PLANNING_SECTIONS as readonly string[]).includes(name)

/** Se o elemento está inteiro à vista entre as duas barras (as margens do scroll-padding do html). */
function inView(element: HTMLElement): boolean {
  const style = getComputedStyle(document.documentElement)
  const top = parseFloat(style.scrollPaddingTop) || 0
  const bottom = window.innerHeight - (parseFloat(style.scrollPaddingBottom) || 0)
  const rect = element.getBoundingClientRect()
  return rect.top >= top && rect.bottom <= bottom
}

/**
 * A chegada ao Planejamento com o # de uma seção (/tetos antigo, "Ver tetos" e "Ver previsão" do Resumo): quando
 * `ready` (as três seções terminaram de carregar, e a página não pula mais), o foco vai ao título da seção. Se o título
 * não está à vista entre as barras, a seção vai para o alto da tela (o `start` respeita a margem da barra do topo).
 * O `nearest` não serve: vindo do Resumo rolado, a tela pode cair no meio de uma seção mais alta que ela, e ele acha a
 * seção à vista com o título escondido acima. Uma vez por chegada: os dados que voltam a carregar não puxam o foco de
 * novo. O # fica no endereço.
 */
export function useArrivalFocus(ready: boolean): void {
  const location = useLocation()
  const arrived = useRef<string | null>(null)
  useEffect(() => {
    const section = location.hash.slice(1)
    if (!ready || !isSection(section) || arrived.current === location.key) return
    arrived.current = location.key
    const heading = document.getElementById(`${section}-titulo`)
    heading?.focus({ preventScroll: true })
    if (heading && !inView(heading)) document.getElementById(section)?.scrollIntoView({ block: 'start' })
  }, [ready, location.hash, location.key])
}
