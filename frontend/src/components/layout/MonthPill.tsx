import { CalendarCheckIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useMonthParam } from '@/hooks/usePeriodParams'
import { addMonths, currentMonth, formatMonthAbbr, formatMonthLabel } from '@/lib/dates'

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * O mês das páginas com mês, no centro da barra do topo. Troca só o ?mes= do endereço: o resto do ? fica, e o # sai
 * (o setSearchParams navega para "?…"). No celular, o mês aparece abreviado e o "Mês atual" vira ícone, para a barra
 * caber em 390px; o leitor de tela ouve o nome inteiro.
 */
export function MonthPill() {
  const [month, setMonth] = useMonthParam()
  const today = currentMonth()
  return (
    <div
      role="group"
      aria-label="Escolher mês"
      className="flex items-center gap-0.5 rounded-full border bg-card/80 p-0.5 shadow-xs"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="rounded-full"
        aria-label="Mês anterior"
        onClick={() => setMonth(addMonths(month, -1))}
      >
        <ChevronLeftIcon />
      </Button>
      <span className="px-1 text-center text-sm font-semibold whitespace-nowrap md:min-w-36" aria-live="polite">
        <span aria-hidden="true" className="md:hidden">
          {capitalize(formatMonthAbbr(month))} {month.slice(0, 4)}
        </span>
        <span className="max-md:sr-only">{capitalize(formatMonthLabel(month))}</span>
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        className="rounded-full"
        aria-label="Próximo mês"
        onClick={() => setMonth(addMonths(month, 1))}
      >
        <ChevronRightIcon />
      </Button>
      {month !== today && (
        <Button
          variant="ghost"
          size="sm"
          className="rounded-full max-md:size-7 max-md:px-0"
          onClick={() => setMonth(today)}
        >
          <CalendarCheckIcon aria-hidden className="md:hidden" />
          <span className="max-md:sr-only">Mês atual</span>
        </Button>
      )}
    </div>
  )
}
