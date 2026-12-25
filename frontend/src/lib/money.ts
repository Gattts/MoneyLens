import { MASKED_AMOUNT, areValuesHidden } from './hidden-values'
import type { Bucket, Kind } from './types'

/** Valores trafegam em centavos inteiros: nunca usamos float para dinheiro. */

export const MAX_AMOUNT_CENTS = 100_000_000_000 // R$ 1 bilhão, mesmo limite da API

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const plain = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

// "1.234,56" ou "1234,56": vírgula decimal, pontos opcionais de milhar.
const COMMA_DECIMAL = /^(\d{1,3}(\.\d{3})*|\d+)(,\d{1,2})?$/
// "1.234" ou "1.234.567": só milhar (como se escreve no Brasil).
const DOT_THOUSANDS = /^\d{1,3}(\.\d{3})+$/
// "1234.56" ou "12.5": ponto decimal (teclado numérico de alguns celulares).
const DOT_DECIMAL = /^\d+(\.\d{1,2})?$/

/** Converte o que a pessoa digitou em centavos. Devolve null se não for um valor válido. */
export function parseMoneyToCents(raw: string): number | null {
  const text = raw.replace(/R\$/i, '').replace(/\s/g, '')
  let normalized: string
  if (text.includes(',')) {
    if (!COMMA_DECIMAL.test(text)) return null
    normalized = text.replace(/\./g, '').replace(',', '.')
  } else if (DOT_THOUSANDS.test(text)) {
    normalized = text.replace(/\./g, '')
  } else if (DOT_DECIMAL.test(text)) {
    normalized = text
  } else {
    return null
  }
  const [whole, fraction = ''] = normalized.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

/** O valor como a tela mostra: com o olho fechado, vira "R$ •••••". */
export function formatCents(cents: number): string {
  return areValuesHidden() ? MASKED_AMOUNT : formatCentsVisible(cents)
}

/** O valor para o leitor de tela num `aria-label` ou `title`: com o olho fechado, "valor oculto". */
export function spokenCents(cents: number): string {
  return areValuesHidden() ? 'valor oculto' : formatCentsVisible(cents)
}

/** O valor real mesmo com o olho fechado: formulários (campos e textos de ajuda). */
export function formatCentsVisible(cents: number): string {
  return currency.format(cents / 100)
}

/** O número curto do eixo dos gráficos ("123,5 mil"); com o olho fechado, "•••". */
export function formatAxisValue(value: number): string {
  return areValuesHidden() ? '•••' : compact.format(value)
}

/**
 * A direção de um resultado pelo sinal: positivo é entrada, negativo é saída. Zero não é nem um nem outro e fica
 * sem seta e sem cor. Quem mostra o valor usa isto no lugar de "+" e "-".
 */
export function directionOf(cents: number): 'income' | 'expense' | undefined {
  return cents > 0 ? 'income' : cents < 0 ? 'expense' : undefined
}

/**
 * A cor de um lançamento ou de uma fixa: a entrada ↑, a saída ↓ e o que vai para a Poupança na cor do grupo, sem
 * seta. Guardar não é gastar: o aporte fica fora do que saiu e aparece como investido.
 */
export function entryTone(entry: { kind: Kind; bucket: Bucket | null }): 'income' | 'expense' | 'savings' {
  return entry.kind === 'expense' && entry.bucket === 'savings' ? 'savings' : entry.kind
}

/** Texto para preencher um campo de valor ao editar ("1.234,56"). */
export function centsToInput(cents: number): string {
  return plain.format(cents / 100)
}
