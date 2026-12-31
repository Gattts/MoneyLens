import { PageHeader } from '@/components/page'
import { AnnualSection } from '@/features/annual/AnnualSection'
import { ForecastSection } from '@/features/forecast/ForecastSection'
import { LimitsSection } from '@/features/limits/LimitsSection'
import { useMonthParam, useYearParam } from '@/hooks/usePeriodParams'
import { useForecast, useForecastModels, useLimits, useYearSummary } from '@/lib/queries'

import { useArrivalFocus } from './useArrivalFocus'

/**
 * O Planejamento junta numa página os Tetos (do mês da pílula), a Previsão (do mês atual) e o Anual (com o seletor de
 * ano dele), do período mais curto para o mais longo. Os endereços antigos de cada um levam à seção (MovedTo).
 */
export function PlanningPage() {
  // As mesmas consultas das seções (o React Query não as repete): a chegada pelo # espera tudo o que as três seções
  // carregam, com sucesso ou erro. Os Treinos do modelo ficam na Previsão, acima do Anual: mudam a altura dela.
  const [month] = useMonthParam()
  const [year] = useYearParam()
  const limits = useLimits(month)
  const forecast = useForecast()
  const models = useForecastModels()
  const summary = useYearSummary(year)
  useArrivalFocus(!limits.isPending && !forecast.isPending && !models.isPending && !summary.isPending)
  return (
    <>
      <PageHeader title="Planejamento" />
      <LimitsSection />
      <ForecastSection />
      <AnnualSection />
    </>
  )
}
