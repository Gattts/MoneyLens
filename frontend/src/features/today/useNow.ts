import { useEffect, useState } from 'react'

const MINUTE = 60_000

/**
 * A data e a hora do aparelho. Troca quando o minuto vira e, como o navegador segura os timers de uma aba
 * escondida, também na hora em que a aba volta a ficar visível.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      setNow(new Date())
      schedule()
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE))
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick()
    }
    schedule()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return now
}
