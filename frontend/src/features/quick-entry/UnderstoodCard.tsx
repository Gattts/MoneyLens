/**
 * O "Entendi assim": o que a frase deu, com o valor grande, a descrição e os pedaços (tipo, categoria, pagamento, dia
 * e parcelas). Cada um é um botão que abre, ali mesmo, o controle dele. Nada grava sem o toque em "Salvar".
 */
import { CheckIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { type FormEvent, type KeyboardEvent, type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ZodType } from 'zod'

import { LoadingBlock, QueryError } from '@/components/query-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { paymentLabel, selectable } from '@/features/entries/entry-rules'
import { TODAY_FOCUS } from '@/features/today/focus'
import { MAX_INSTALLMENTS, transactionSchema, type TransactionFormValues } from '@/features/transactions/schema'
import { api, ApiError } from '@/lib/api'
import { addDays } from '@/lib/dates'
import { KIND_LABELS, PAYMENT_LABELS, PAYMENT_METHODS } from '@/lib/labels'
import { centsToInput, formatCentsVisible, parseMoneyToCents } from '@/lib/money'
import { useCards, useCategories, useRefreshData } from '@/lib/queries'
import type { Card, Category, Kind, TransactionDraft } from '@/lib/types'
import { isCoarsePointer } from '@/lib/pointer'
import { cn } from '@/lib/utils'
import { MAX_DATE, MIN_DATE } from '@/lib/validation'

import {
  canSave,
  dateLabel,
  installmentProblem,
  installmentsLabel,
  MISSING_TEXT,
  missingLine,
  missingPieces,
  type Piece,
  spokenReading,
  toCreatePayload,
  toFormValues,
  withKind,
  withPayment,
} from './draft'

type Control = 'amount' | 'description' | 'kind' | 'category' | 'payment' | 'date' | 'installments'

/** O nome de cada pedaço para o leitor de tela ("Valor: R$ 32,00") e o do controle que ele abre. */
const LABELS: Record<Control, string> = {
  amount: 'Valor',
  description: 'Descrição',
  kind: 'Tipo',
  category: 'Categoria',
  payment: 'Pagamento',
  date: 'Dia',
  installments: 'Parcelas',
}

/** As mesmas regras da janela "Novo lançamento". */
const RULES = transactionSchema.shape
const KINDS: Kind[] = ['expense', 'income']
/** As formas sem cartão; os cartões entram um a um, pelo nome. */
const METHODS = PAYMENT_METHODS.filter((method) => method !== 'credit_card')
/** O tempo para o leitor de tela conhecer a região vazia antes de o texto chegar. */
const ANNOUNCE_DELAY_MS = 100

const TOUCH = 'min-h-11 md:min-h-9'
/** Com o contorno dos botões do card Dinheiro (o `outline` do Button). */
const CHIP = `inline-flex ${TOUCH} items-center gap-1.5 rounded-full border border-border bg-background px-3 text-sm motion-press hover:bg-muted data-[state=open]:bg-muted dark:border-input dark:bg-input/30 dark:hover:bg-input/50 ${TODAY_FOCUS}`
const LINE = `-mx-2 inline-flex ${TOUCH} max-w-full items-center gap-1.5 rounded-lg px-2 text-left break-words motion-press hover:bg-muted data-[state=open]:bg-muted ${TODAY_FOCUS}`
const SURFACE = {
  today: 'today-card bg-card text-card-foreground shadow-sm',
  dock: 'bg-popover text-popover-foreground shadow-lg',
}
/**
 * Na gaveta, a caixa acima da barra rola num celular baixo: "Corrigir" e "Salvar" ficam presos embaixo dela, com o
 * fundo do card, sem subir a altura da caixa (o teclado já tira metade da tela). As margens negativas levam o fundo
 * até a borda do card e trocam o espaço de cima e o de baixo do card por espaço da própria fileira.
 */
const ACTIONS = {
  today: '',
  dock: 'sticky bottom-0 -mx-4 -mt-3 -mb-4 rounded-b-2xl bg-popover px-4 pt-3 pb-4',
}

export interface UnderstoodCardProps {
  reading: TransactionDraft
  /** O dia do aparelho, para "Hoje" e "Ontem". */
  today: string
  /** Na Hoje, o cartão da página; na gaveta do celular, as cores das janelas. */
  variant: 'today' | 'dock'
  /** Uma das primeiras leituras da conta: uma linha diz que os pedaços se corrigem com um toque. */
  hint: boolean
  /** Depois de gravar, do aviso e de mandar atualizar os dados. */
  onSaved: () => void
  /**
   * A gravação começou (true) ou terminou (false), tenha gravado ou não. O `false` vem depois do `onSaved`, mesmo com o
   * card já fora da tela: quem mostra o card não deixa o Esc do campo nem o da gaveta fechá-lo no meio.
   */
  onSaving?: (saving: boolean) => void
  /** "Corrigir": a janela "Novo lançamento" começa deste rascunho. */
  onCorrect: (values: TransactionFormValues) => void
  /** O X e o Esc: fecha sem gravar. Enquanto grava, nenhum dos dois fecha o card. */
  onDismiss: () => void
}

/**
 * O rascunho corrigido mora aqui, começando da leitura; quem mostra o card troca a `key` a cada leitura nova.
 */
export function UnderstoodCard({
  reading,
  today,
  variant,
  hint,
  onSaved,
  onSaving,
  onCorrect,
  onDismiss,
}: UnderstoodCardProps) {
  const categories = useCategories()
  const cards = useCards()
  const refresh = useRefreshData()
  const [draft, setDraft] = useState(reading)
  const [open, setOpen] = useState<Control | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const sending = useRef(false)
  /** O card está na tela; desmontado no meio da gravação, a recusa vai para um aviso. */
  const onScreen = useRef(false)
  useEffect(() => {
    onScreen.current = true
    return () => {
      onScreen.current = false
    }
  }, [])
  const dateChip = useRef<HTMLButtonElement>(null)
  const parcelsChip = useRef<HTMLButtonElement>(null)
  const announce = useAfterMount(ANNOUNCE_DELAY_MS)
  const id = useId()

  const loadError = categories.error ?? cards.error
  const ready = Boolean(categories.data && cards.data)
  const categoryList = categories.data ?? []
  const activeCards = selectable(cards.data ?? [])
  const chosen = categoryList.find((category) => category.id === draft.category_id)
  const missing = missingPieces(draft)
  const missingText = missingLine(missing)
  const problem = installmentProblem(draft)
  const parcels = installmentsLabel(draft)
  const kindCategories = selectable(categoryList, draft.category_id).filter((category) => category.kind === draft.kind)

  function toggle(control: Control) {
    return (next: boolean) => setOpen((current) => (next ? control : current === control ? null : current))
  }

  /** Um pedaço corrigido: o erro do servidor era do rascunho anterior e sai. */
  function change(next: TransactionDraft, { close = true } = {}) {
    setDraft(next)
    setError(null)
    if (close) setOpen(null)
  }

  /** Os cartões ativos, com o título "Cartões" à vista; só despesa vai no cartão. */
  function cardOptions(className: string) {
    if (draft.kind !== 'expense' || activeCards.length === 0) return null
    return (
      <Options title="Cartões" className={className}>
        {activeCards.map((card) => (
          <Option
            key={card.id}
            pressed={draft.payment_method === 'credit_card' && draft.card_id === card.id}
            onSelect={() => change(withPayment(draft, 'credit_card', card.id))}
          >
            {card.name}
          </Option>
        ))}
      </Options>
    )
  }

  /** Com uma parcela só, o pedaço das parcelas some: o foco vai para o do dia, ao lado, e não se perde. */
  function keepFocus(event: Event) {
    if (parcelsChip.current) return
    event.preventDefault()
    dateChip.current?.focus()
  }

  async function save() {
    if (sending.current || !canSave(draft)) return
    sending.current = true
    setSaving(true)
    onSaving?.(true)
    setError(null)
    try {
      const created = await api.transactions.create(toCreatePayload(draft))
      toast.success(created.length > 1 ? `Compra lançada em ${created.length} parcelas.` : 'Lançamento salvo.')
      void refresh()
      onSaved()
    } catch (caught) {
      sending.current = false
      setSaving(false)
      setError(refusal(caught))
      // O card saiu da tela no meio da gravação (a gaveta fechou, veio uma frase nova): sem ele, a recusa vira aviso,
      // como a resposta boa, para o lançamento não se perder calado.
      if (!onScreen.current)
        toast.error(`O lançamento "${draft.description?.trim()}" não foi salvo. ${refusal(caught)}`)
    } finally {
      onSaving?.(false)
    }
  }

  function dismissOnEscape(event: KeyboardEvent<HTMLElement>) {
    // De dentro para fora: o controle aberto fecha primeiro (o Radix marca o evento), e só depois o card.
    if (event.key !== 'Escape' || event.defaultPrevented || open !== null) return
    // Gravando, o Esc fica com o card: fechá-lo no meio esconderia se o lançamento entrou ou não.
    event.preventDefault()
    if (!saving) onDismiss()
  }

  const describedBy = [missingText && `${id}-falta`, problem && `${id}-parcelas`].filter(Boolean).join(' ')
  return (
    <section
      aria-label="Entendi assim"
      onKeyDown={dismissOnEscape}
      className={cn('flex flex-col gap-3 rounded-2xl border p-4', SURFACE[variant])}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="pt-1">
          <p className="text-sm font-medium text-muted-foreground">Entendi assim:</p>
          {hint && ready && !loadError && (
            <p className="text-xs text-muted-foreground">
              {isCoarsePointer() ? 'Toque' : 'Clique'} num pedaço para corrigir.
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Fechar"
          disabled={saving}
          onClick={onDismiss}
          className="-mt-1 -mr-1 size-11 rounded-full md:size-9"
        >
          <XIcon aria-hidden />
        </Button>
      </div>

      {loadError ? (
        <QueryError error={loadError} />
      ) : !ready ? (
        <LoadingBlock rows={3} />
      ) : (
        <>
          <div className="flex flex-col items-start">
            <PieceControl
              control="amount"
              shown={draft.amount_cents === null ? null : formatCentsVisible(draft.amount_cents)}
              missing="amount"
              className={cn(LINE, 'text-2xl font-semibold tabular-nums')}
              open={open}
              onOpenChange={toggle('amount')}
            >
              <FieldControl
                label={LABELS.amount}
                initial={draft.amount_cents === null ? '' : centsToInput(draft.amount_cents)}
                rule={RULES.amount}
                inputMode="decimal"
                onApply={(value) => change({ ...draft, amount_cents: parseMoneyToCents(value) })}
              />
            </PieceControl>
            <PieceControl
              control="description"
              shown={draft.description?.trim() || null}
              missing="description"
              className={cn(LINE, 'text-base')}
              open={open}
              onOpenChange={toggle('description')}
            >
              <FieldControl
                label={LABELS.description}
                initial={draft.description ?? ''}
                rule={RULES.description}
                onApply={(value) => change({ ...draft, description: value })}
              />
            </PieceControl>
          </div>

          <div className="flex flex-wrap gap-2">
            <PieceControl
              control="kind"
              shown={KIND_LABELS[draft.kind]}
              className={CHIP}
              open={open}
              onOpenChange={toggle('kind')}
            >
              <Options>
                {KINDS.map((kind) => (
                  <Option key={kind} pressed={draft.kind === kind} onSelect={() => change(withKind(draft, kind))}>
                    {KIND_LABELS[kind]}
                  </Option>
                ))}
              </Options>
            </PieceControl>
            <PieceControl
              control="category"
              shown={chosen ? categoryText(chosen) : null}
              missing="category"
              className={CHIP}
              open={open}
              onOpenChange={toggle('category')}
            >
              <Options className="max-h-72 overflow-y-auto">
                {kindCategories.map((category) => (
                  <Option
                    key={category.id}
                    pressed={category.id === draft.category_id}
                    onSelect={() => change({ ...draft, category_id: category.id })}
                  >
                    {categoryText(category)}
                  </Option>
                ))}
              </Options>
              {kindCategories.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Nenhuma categoria de {KIND_LABELS[draft.kind].toLowerCase()} ativa.
                </p>
              )}
            </PieceControl>
            <PieceControl
              control="payment"
              shown={missing.includes('card') ? null : paymentLabel(draft.payment_method, draft.card_id, activeCards)}
              missing="card"
              className={CHIP}
              open={open}
              onOpenChange={toggle('payment')}
            >
              {/* Quando a pergunta é "Qual cartão?", a resposta está nos cartões: eles vêm primeiro. */}
              {missing.includes('card') && cardOptions('mb-1 border-b pb-1')}
              <Options>
                {METHODS.map((method) => (
                  <Option
                    key={method}
                    pressed={draft.payment_method === method}
                    onSelect={() => change(withPayment(draft, method, null))}
                  >
                    {PAYMENT_LABELS[method]}
                  </Option>
                ))}
              </Options>
              {!missing.includes('card') && cardOptions('mt-1 border-t pt-1')}
            </PieceControl>
            <PieceControl
              control="date"
              shown={dateLabel(draft.date, today)}
              className={CHIP}
              open={open}
              onOpenChange={toggle('date')}
              triggerRef={dateChip}
            >
              <DateControl
                date={draft.date}
                today={today}
                onPick={(date) => change({ ...draft, date })}
                onType={(date) => change({ ...draft, date }, { close: false })}
              />
            </PieceControl>
            {parcels && (
              <PieceControl
                control="installments"
                shown={parcels}
                className={CHIP}
                open={open}
                onOpenChange={toggle('installments')}
                triggerRef={parcelsChip}
                onCloseAutoFocus={keepFocus}
              >
                <FieldControl
                  label={LABELS.installments}
                  initial={String(draft.installments)}
                  rule={RULES.installments}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_INSTALLMENTS}
                  onApply={(value) => change({ ...draft, installments: Number(value) })}
                />
              </PieceControl>
            )}
          </div>

          {missingText && (
            <p id={`${id}-falta`} className="text-sm text-muted-foreground">
              {missingText}
            </p>
          )}
          {problem && (
            <p id={`${id}-parcelas`} className="text-sm text-destructive">
              {problem}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <div className={cn('flex flex-wrap justify-end gap-2', ACTIONS[variant])}>
            <Button
              type="button"
              variant="outline"
              className={cn('h-auto px-4', TOUCH)}
              // Enquanto grava, a janela não abre: salvar ali duplicaria o lançamento que já está indo.
              disabled={saving}
              onClick={() => onCorrect(toFormValues(draft, categoryList))}
            >
              Corrigir
            </Button>
            <Button
              type="button"
              className={cn('h-auto px-4', TOUCH)}
              disabled={saving || !canSave(draft)}
              aria-describedby={describedBy || undefined}
              onClick={() => void save()}
            >
              Salvar
            </Button>
          </div>
        </>
      )}

      <p role="status" className="sr-only">
        {announce && ready ? spokenReading(reading, spokenNames(reading, categoryList, activeCards), today) : ''}
      </p>
    </section>
  )
}

/** Vira `true` um instante depois de montar. */
function useAfterMount(delay: number): boolean {
  const [after, setAfter] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setAfter(true), delay)
    return () => window.clearTimeout(timer)
  }, [delay])
  return after
}

const categoryText = (category: Category) => `${category.icon} ${category.name}`.trim()

/** Os nomes que a leitura falada usa: a categoria sem o ícone e a forma de pagamento (ou o cartão). */
function spokenNames(draft: TransactionDraft, categories: Category[], cards: Card[]) {
  return {
    category: categories.find((category) => category.id === draft.category_id)?.name ?? null,
    payment: paymentLabel(draft.payment_method, draft.card_id, cards),
  }
}

/** A recusa do servidor: o primeiro erro de campo, ou a mensagem geral. */
function refusal(caught: unknown): string {
  if (!(caught instanceof ApiError)) return 'Erro inesperado. Tente de novo.'
  return Object.values(caught.fieldErrors)[0] ?? caught.message
}

interface PieceControlProps {
  control: Control
  /** O que o pedaço mostra; `null` quando falta. */
  shown: string | null
  /** O texto no lugar do que falta. */
  missing?: Piece
  className: string
  open: Control | null
  onOpenChange: (open: boolean) => void
  triggerRef?: Ref<HTMLButtonElement>
  onCloseAutoFocus?: (event: Event) => void
  children: ReactNode
}

/**
 * Um pedaço: o botão e o controle que ele abre. A tela mostra só o valor; o leitor de tela ouve o rótulo junto
 * ("Categoria: 🍽️ Comida fora"), e o nome contém o texto visível, para quem fala com o computador.
 */
function PieceControl({
  control,
  shown,
  missing,
  className,
  open,
  onOpenChange,
  triggerRef,
  onCloseAutoFocus,
  children,
}: PieceControlProps) {
  const absent = shown === null && missing !== undefined
  return (
    <Popover open={open === control} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={`${LABELS[control]}: ${absent ? MISSING_TEXT[missing] : shown}`}
          className={cn(className, absent && 'border-dashed border-warning text-warning')}
        >
          {absent ? (
            <>
              <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
              {MISSING_TEXT[missing]}
            </>
          ) : (
            shown
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={LABELS[control]} onCloseAutoFocus={onCloseAutoFocus} className="flex flex-col gap-1">
        {children}
      </PopoverContent>
    </Popover>
  )
}

/** Uma lista de escolhas; com `title`, o título aparece em cima e dá nome ao grupo. */
function Options({ title, className, children }: { title?: string; className?: string; children: ReactNode }) {
  const titleId = useId()
  return (
    <div role="group" aria-labelledby={title ? titleId : undefined} className={cn('flex flex-col gap-1', className)}>
      {title && (
        <p id={titleId} className="px-2 pt-1 text-xs font-medium text-muted-foreground">
          {title}
        </p>
      )}
      {children}
    </div>
  )
}

function Option({ pressed, onSelect, children }: { pressed: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onSelect}
      className={`flex ${TOUCH} w-full items-center justify-between gap-2 rounded-md px-3 text-left text-sm hover:bg-muted aria-pressed:font-semibold ${TODAY_FOCUS}`}
    >
      <span className="min-w-0">{children}</span>
      {pressed && <CheckIcon aria-hidden className="size-4 shrink-0" />}
    </button>
  )
}

interface FieldControlProps {
  label: string
  initial: string
  rule: ZodType<string>
  onApply: (value: string) => void
  type?: 'text' | 'number'
  inputMode?: 'decimal' | 'numeric'
  min?: number
  max?: number
}

/** O campo do valor, da descrição ou das parcelas: o Enter e "Pronto" aplicam; o Esc fecha sem aplicar. */
function FieldControl({ label, initial, rule, onApply, type = 'text', inputMode, min, max }: FieldControlProps) {
  const id = useId()
  const [value, setValue] = useState(initial)
  const [problem, setProblem] = useState<string | null>(null)

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = rule.safeParse(value)
    if (result.success) onApply(result.data)
    else setProblem(result.error.issues[0]?.message ?? 'Valor inválido.')
  }

  return (
    <form noValidate onSubmit={apply} className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        inputMode={inputMode}
        min={min}
        max={max}
        value={value}
        autoComplete="off"
        onChange={(event) => setValue(event.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-erro` : undefined}
        className={TOUCH}
      />
      {problem && (
        <p id={`${id}-erro`} className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <Button type="submit" className={cn('h-auto self-end px-4', TOUCH)}>
        Pronto
      </Button>
    </form>
  )
}

interface DateControlProps {
  date: string
  today: string
  /** "Hoje" e "Ontem": aplicam e fecham. */
  onPick: (date: string) => void
  /** A data escolhida no campo: aplica sem fechar, só quando é válida. */
  onType: (date: string) => void
}

function DateControl({ date, today, onPick, onType }: DateControlProps) {
  const id = useId()
  const yesterday = addDays(today, -1)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        {[
          { day: today, text: 'Hoje' },
          { day: yesterday, text: 'Ontem' },
        ].map(({ day, text }) => (
          // O escolhido, como nas outras listas do card: o ✓ e o negrito, e não só a cor.
          <Button
            key={text}
            type="button"
            variant="outline"
            aria-pressed={date === day}
            className={cn('h-auto flex-1 aria-pressed:bg-muted aria-pressed:font-semibold', TOUCH)}
            onClick={() => onPick(day)}
          >
            {text}
            {date === day && <CheckIcon aria-hidden className="size-4 shrink-0" />}
          </Button>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>Escolher a data</Label>
        {/* Sem controlar o valor: o navegador guarda o ano a meio de digitar, e só a data válida entra. */}
        <Input
          id={id}
          type="date"
          min={MIN_DATE}
          max={MAX_DATE}
          defaultValue={date}
          onChange={(event) => {
            if (RULES.date.safeParse(event.target.value).success) onType(event.target.value)
          }}
          className={TOUCH}
        />
      </div>
    </div>
  )
}
