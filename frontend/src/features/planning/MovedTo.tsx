import { Navigate, useLocation } from 'react-router'

import type { PlanningSection } from './sections'

/**
 * Os endereços antigos de Tetos, Previsão e Anual (links salvos, histórico): levam à seção do Planejamento, com o `?`
 * junto (o ?mes= dos tetos, o ?ano= do anual). O `replace` troca o endereço sem deixar um passo a mais no Voltar.
 */
export function MovedTo({ section }: { section: PlanningSection }) {
  const location = useLocation()
  return <Navigate replace to={{ pathname: '/planejamento', search: location.search, hash: `#${section}` }} />
}
