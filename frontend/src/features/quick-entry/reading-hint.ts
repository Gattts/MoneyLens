/** Em quantas leituras de cada conta o card mostra a dica de tocar num pedaço. */
export const HINT_READINGS = 3

/** No navegador: `{ [conta]: leituras com a dica }`. */
export const READING_HINT_KEY = 'moneylens:entendi-dica'

/** O que está guardado. Lixo, outro formato ou `localStorage` que lança valem como nada guardado. */
function readCounts(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(READING_HINT_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/**
 * Uma leitura nova da conta: se ela ainda está entre as primeiras, conta mais uma e responde `true`, e o card mostra a
 * dica. Sem onde guardar, a dica aparece a cada vez.
 */
export function takeReadingHint(account: string): boolean {
  const counts = readCounts()
  const stored = counts[account]
  const shown = typeof stored === 'number' && Number.isInteger(stored) && stored > 0 ? stored : 0
  if (shown >= HINT_READINGS) return false
  try {
    localStorage.setItem(READING_HINT_KEY, JSON.stringify({ ...counts, [account]: shown + 1 }))
  } catch {
    // Sem onde guardar: a dica volta na próxima leitura.
  }
  return true
}
