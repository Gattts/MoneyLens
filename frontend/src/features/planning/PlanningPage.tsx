import { PageHeader } from '@/components/page'
import { AnnualSection } from '@/features/annual/AnnualSection'
import { ForecastSection } from '@/features/forecast/ForecastSection'
import { LimitsSection } from '@/features/limits/LimitsSection'

/**
 * O Planejamento junta numa página os Tetos (do mês da pílula), a Previsão (do mês atual) e o Anual (com o seletor de
 * ano dele), do período mais curto para o mais longo. Os endereços antigos de cada um levam à seção (MovedTo).
 */
export function PlanningPage() {
  return (
    <>
      <PageHeader title="Planejamento" />
      <LimitsSection />
      <ForecastSection />
      <AnnualSection />
    </>
  )
}
