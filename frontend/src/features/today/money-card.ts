import type { Transaction } from '@/lib/types'

/** Os lançamentos com a data do dia. */
export function entriesOn(list: Transaction[], day: string): Transaction[] {
  return list.filter((entry) => entry.date === day)
}

/** Os últimos lançados, pela ordem em que foram criados: os de `id` maior primeiro. */
export function latestEntries(list: Transaction[], count = 3): Transaction[] {
  return [...list].sort((a, b) => b.id - a.id).slice(0, count)
}
