/**
 * Datas trafegam como texto ISO ("2026-10-27") e meses como "2026-10".
 * Nada aqui usa toISOString(): ele converte para UTC e, no Brasil, muda o dia depois das 21h.
 */

const pad = (value: number) => String(value).padStart(2, '0')

const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function currentMonth(now = new Date()): string {
  return monthOf(todayIso(now))
}

export function monthOf(iso: string): string {
  return iso.slice(0, 7)
}

export function addMonths(month: string, count: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const index = year * 12 + (monthNumber - 1) + count
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

/** A data `days` dias depois de `iso` (negativo volta), sem passar pelo fuso. */
export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  const moved = new Date(Date.UTC(year, month - 1, day + days))
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`
}

/**
 * A fatura (pelo mês em que fecha) de uma data: do dia do fechamento em diante, a seguinte. O fechamento fica
 * limitado ao fim do mês (dia 31 fecha em 28 em fevereiro), como no backend.
 */
export function invoiceMonthFor(isoDate: string, closingDay: number): string {
  const month = monthOf(isoDate)
  const [year, monthNumber] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return Number(isoDate.slice(8, 10)) < Math.min(closingDay, lastDay) ? month : addMonths(month, 1)
}

export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-')
  return `${day}/${month}/${year}`
}

/** "05/11" a partir de "2026-11-05". */
export function formatDayMonth(iso: string): string {
  const [, month, day] = iso.split('-')
  return `${day}/${month}`
}

export function formatMonthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  return monthLabel.format(new Date(Date.UTC(year, monthNumber - 1, 1)))
}

const MONTH_ABBREVIATIONS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** "out" a partir de "2026-10" ou "2026-10-27". */
export function formatMonthAbbr(value: string): string {
  return MONTH_ABBREVIATIONS[Number(value.split('-')[1]) - 1]
}

/** Dias de `today` até `iso` (negativo se já passou), as duas datas "AAAA-MM-DD". */
export function daysUntil(iso: string, today = todayIso()): number {
  const toUtc = (value: string) => {
    const [year, month, day] = value.split('-').map(Number)
    return Date.UTC(year, month - 1, day)
  }
  return Math.round((toUtc(iso) - toUtc(today)) / 86_400_000)
}

/** "out/2026" a partir de "2026-10" ou "2026-10-27". */
export function formatMonthShort(value: string): string {
  const [year, monthNumber] = value.split('-').map(Number)
  return `${MONTH_ABBREVIATIONS[monthNumber - 1]}/${year}`
}

// "07/2027", "7/2027" ou só dígitos "072027" (o teclado numérico do celular não tem barra).
const MONTH_TYPED_BR = /^(\d{1,2})\/?(\d{4})$/
const MONTH_TYPED_ISO = /^(\d{4})-(\d{2})$/

/** Mês digitado ("07/2027", "072027" ou "2027-07") → "2027-07". Fora de 2000–2100 ou inválido → null. */
export function parseMonthInput(text: string): string | null {
  const value = text.trim()
  const br = MONTH_TYPED_BR.exec(value)
  const iso = MONTH_TYPED_ISO.exec(value)
  const year = Number(br ? br[2] : iso?.[1])
  const month = Number(br ? br[1] : iso?.[2])
  if (!(month >= 1 && month <= 12 && year >= 2000 && year <= 2100)) return null
  return `${year}-${pad(month)}`
}

/** "2027-07" → "07/2027", o jeito de escrever que o campo de mês aceita. */
export function formatMonthInput(month: string): string {
  const [year, monthNumber] = month.split('-')
  return `${monthNumber}/${year}`
}
