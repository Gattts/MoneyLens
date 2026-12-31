import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

import { PLANNING_SECTIONS, type PlanningSection } from './sections'

const isSection = (name: string): name is PlanningSection => (PLANNING_SECTIONS as readonly string[]).includes(name)

/**
 * A chegada ao Planejamento com o # de uma seção (/tetos antigo, "Ver tetos" e "Ver previsão" do Resumo): quando
 * `ready` (as três seções terminaram de carregar, e a página não pula mais), o foco vai ao título da seção e ela vem
 * para a tela só se não estava nela (o `nearest` respeita as margens das duas barras). Uma vez por chegada: os dados
 * que voltam a carregar não puxam o foco de novo. O # fica no endereço.
 */
export function useArrivalFocus(ready: boolean): void {
  const location = useLocation()
  const arrived = useRef<string | null>(null)
  useEffect(() => {
    const section = location.hash.slice(1)
    if (!ready || !isSection(section) || arrived.current === location.key) return
    arrived.current = location.key
    document.getElementById(`${section}-titulo`)?.focus({ preventScroll: true })
    document.getElementById(section)?.scrollIntoView({ block: 'nearest' })
  }, [ready, location.hash, location.key])
}
