import { BellRingIcon } from 'lucide-react'

import { MaskedText } from '@/components/money-display'
import { Button } from '@/components/ui/button'
import { useAlertsPanel } from './alerts-context'
import { bellMessage, useBellItems } from './bell-items'

const SHOWN = 3

/**
 * Aviso do Resumo do mês atual, logo depois das Pendências: alertas de teto e lembretes de hoje ou vencidos ainda não
 * lidos.
 */
export function AlertBanner() {
  const panel = useAlertsPanel()
  const unread = useBellItems().highlighted.slice(0, SHOWN)
  if (unread.length === 0) return null
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex items-start gap-3">
        <BellRingIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
        <ul className="flex flex-col gap-1 text-sm">
          {unread.map((item) => (
            <li key={item.key}>
              <MaskedText text={bellMessage(item)} />
            </li>
          ))}
        </ul>
      </div>
      <Button variant="outline" size="sm" onClick={panel.open}>
        Ver todos
      </Button>
    </div>
  )
}
