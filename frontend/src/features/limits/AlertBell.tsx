import { BellIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { useAlertsPanel } from './alerts-context'
import { useBellItems } from './bell-items'

export function AlertBell() {
  const { unread, ready } = useBellItems()
  const panel = useAlertsPanel()
  // O sino balança uma vez quando chegam avisos novos com a tela já aberta. A primeira contagem é só o ponto de
  // partida (abrir a tela não balança), e ler os avisos (o número cai) também não.
  const [seen, setSeen] = useState<number | null>(null)
  const [wiggle, setWiggle] = useState(false)
  if (ready && unread !== seen) {
    if (seen !== null && unread > seen) setWiggle(true)
    setSeen(unread)
  }
  return (
    <Button variant="ghost" size="icon" aria-label="Avisos" className="relative" onClick={panel.open}>
      <BellIcon aria-hidden className={cn(wiggle && 'motion-wiggle')} onAnimationEnd={() => setWiggle(false)} />
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.625rem] font-semibold leading-4 text-white">
          {unread}
        </span>
      )}
    </Button>
  )
}
