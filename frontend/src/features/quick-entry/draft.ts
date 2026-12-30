/**
 * As regras do rascunho que a frase dá (o "Entendi assim"): o que falta para salvar, as trocas de tipo e de forma de
 * pagamento com as mesmas regras da janela de lançamento, e os textos que a tela e o leitor de tela mostram.
 */
import { defaultBucketOf, kindChange } from '@/features/entries/entry-rules'
import { allowsInstallments, installmentPreview, type TransactionFormValues } from '@/features/transactions/schema'
import { addDays, daysUntil, formatDate, formatDayMonth } from '@/lib/dates'
import { KIND_LABELS } from '@/lib/labels'
import { centsToInput, formatCentsVisible } from '@/lib/money'
import type { Category, Kind, PaymentMethod, TransactionCreate, TransactionDraft } from '@/lib/types'

/** Os pedaços obrigatórios que podem faltar, na ordem em que o card os mostra. */
export type Piece = 'amount' | 'description' | 'category' | 'card'

/** O texto no lugar do pedaço que falta. */
export const MISSING_TEXT: Record<Piece, string> = {
  amount: 'Quanto foi?',
  description: 'O que foi?',
  category: 'Escolha a categoria',
  card: 'Qual cartão?',
}

/** Como a linha do que falta chama cada pedaço. */
const MISSING_NAME: Record<Piece, string> = {
  amount: 'o valor',
  description: 'a descrição',
  category: 'a categoria',
  card: 'o cartão',
}

/** A mesma mensagem que o servidor dá. */
export const INSTALLMENT_PROBLEM = 'Parcelamento só existe no cartão de crédito, no Pix e no boleto.'

const MAX_DESCRIPTION = 120
const LIST = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

export function missingPieces(draft: TransactionDraft): Piece[] {
  const pieces: Piece[] = []
  if (draft.amount_cents === null) pieces.push('amount')
  if (!draft.description?.trim()) pieces.push('description')
  if (draft.category_id === null) pieces.push('category')
  if (draft.payment_method === 'credit_card' && draft.card_id === null) pieces.push('card')
  return pieces
}

/** "Para salvar, falta o valor e a categoria."; sem nada faltando, nada. */
export function missingLine(pieces: Piece[]): string | null {
  if (pieces.length === 0) return null
  return `Para salvar, falta ${LIST.format(pieces.map((piece) => MISSING_NAME[piece]))}.`
}

/** Parcelas no débito, no dinheiro ou na transferência: o servidor recusa, e o card avisa antes. */
export function installmentProblem(draft: TransactionDraft): string | null {
  return draft.installments > 1 && !allowsInstallments(draft.payment_method) ? INSTALLMENT_PROBLEM : null
}

export function canSave(draft: TransactionDraft): boolean {
  const description = draft.description?.trim() ?? ''
  return (
    missingPieces(draft).length === 0 && installmentProblem(draft) === null && description.length <= MAX_DESCRIPTION
  )
}

/**
 * A troca de tipo (8.3). Como na janela (`kindChange`), a categoria sai e, na receita, o crédito vira Pix. As parcelas
 * voltando a 1 na receita são do card, e não da janela: no card, as parcelas só valem na despesa.
 */
export function withKind(draft: TransactionDraft, kind: Kind): TransactionDraft {
  if (kind === draft.kind) return draft
  const { payment_method } = kindChange(kind, draft.payment_method)
  return {
    ...draft,
    kind,
    category_id: null,
    payment_method,
    card_id: payment_method === 'credit_card' ? draft.card_id : null,
    installments: kind === 'income' ? 1 : draft.installments,
  }
}

/** O cartão só fica no crédito. */
export function withPayment(draft: TransactionDraft, method: PaymentMethod, cardId: number | null): TransactionDraft {
  return { ...draft, payment_method: method, card_id: method === 'credit_card' ? cardId : null }
}

/** O pedido do POST /api/transactions, só com `canSave`. A faixa do orçamento sai da categoria, no servidor. */
export function toCreatePayload(draft: TransactionDraft): TransactionCreate {
  return {
    description: draft.description?.trim() ?? '',
    kind: draft.kind,
    amount_cents: draft.amount_cents ?? 0,
    date: draft.date,
    category_id: draft.category_id ?? 0,
    bucket: null,
    payment_method: draft.payment_method,
    card_id: draft.payment_method === 'credit_card' ? draft.card_id : null,
    goal_id: null,
    notes: '',
    installments: draft.installments,
  }
}

/** A janela "Novo lançamento" começando do rascunho, com a faixa da categoria na despesa. */
export function toFormValues(draft: TransactionDraft, categories: Category[]): TransactionFormValues {
  const categoryId = draft.category_id === null ? '' : String(draft.category_id)
  return {
    kind: draft.kind,
    description: draft.description ?? '',
    amount: draft.amount_cents === null ? '' : centsToInput(draft.amount_cents),
    date: draft.date,
    category_id: categoryId,
    bucket: draft.kind === 'expense' ? defaultBucketOf(categories, categoryId) : '',
    payment_method: draft.payment_method,
    card_id: draft.card_id === null ? '' : String(draft.card_id),
    installments: String(draft.installments),
    goal_id: '',
    notes: '',
  }
}

/** Até quantos dias de hoje, para um lado ou para o outro, o dia aparece sem o ano: uns 6 meses. */
const NEAR_DAYS = 183

/** "Hoje", "Ontem", "25/12" perto de hoje e no ano de hoje, e "30/12/2025" em outro ano ou a mais de 6 meses. */
export function dateLabel(date: string, today: string): string {
  if (date === today) return 'Hoje'
  if (date === addDays(today, -1)) return 'Ontem'
  // Longe de hoje, o ano aparece mesmo sendo o de hoje: "10/01" dito em 30/12 vira janeiro deste ano, onze meses atrás.
  const near = Math.abs(daysUntil(date, today)) <= NEAR_DAYS
  return near && date.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(date) : formatDate(date)
}

/** O texto da janela, "3× de R$ 100,00"; sem valor, "3 parcelas". Com uma parcela só, nada. */
export function installmentsLabel(draft: TransactionDraft): string | null {
  if (draft.installments <= 1) return null
  if (draft.amount_cents === null) return `${draft.installments} parcelas`
  return installmentPreview(draft.amount_cents, draft.installments)
}

/**
 * A leitura inteira para o leitor de tela, anunciada quando o card aparece: "Entendi assim: Almoço, R$ 32,00, despesa,
 * Comida fora, Nubank, hoje". O que falta não entra na lista e vem no fim, na linha do que falta.
 */
export function spokenReading(
  draft: TransactionDraft,
  names: { category: string | null; payment: string },
  today: string,
): string {
  const parts = [
    draft.description?.trim() || null,
    draft.amount_cents === null ? null : formatCentsVisible(draft.amount_cents),
    KIND_LABELS[draft.kind].toLowerCase(),
    names.category,
    names.payment,
    dateLabel(draft.date, today).toLowerCase(),
    draft.installments > 1 ? `em ${draft.installments} parcelas` : null,
  ].filter((part): part is string => Boolean(part))
  const missing = missingLine(missingPieces(draft))
  return `Entendi assim: ${parts.join(', ')}${missing ? `. ${missing}` : ''}`
}
