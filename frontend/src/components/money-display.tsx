import { Fragment, type ReactNode } from 'react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { MASKED_AMOUNT, useValuesHidden } from '@/lib/hidden-values'
import { directionOf, formatCentsVisible } from '@/lib/money'
import { cn } from '@/lib/utils'

/** Exibição de valores: quantias, cartões de total e barras de progresso que mostram estouro. */

/**
 * O tom de uma quantia. Entrada e saída levam seta (a seta substitui o sinal e o valor sai sem "-"); `negative` é
 * o saldo da conta abaixo de zero, em vermelho com ↓, que o leitor de tela ouve como "negativo". Destaque e
 * poupança só pintam. Sem tom, a quantia herda a cor de quem a contém. Zero não entra nem sai: fica neutro, sem
 * seta e sem cor, qualquer que seja o tom.
 */
export type MoneyTone = 'income' | 'expense' | 'negative' | 'accent' | 'savings'

const TONES: Record<MoneyTone, { className: string; arrow?: '↑' | '↓'; spoken?: string }> = {
  income: { className: 'text-income', arrow: '↑', spoken: 'entrada' },
  expense: { className: 'text-expense', arrow: '↓', spoken: 'saída' },
  negative: { className: 'text-expense', arrow: '↓', spoken: 'negativo' },
  accent: { className: 'text-primary' },
  savings: { className: 'text-savings' },
}

/**
 * Um texto montado com `formatCents` ("disponível R$ •••••"): com o olho fechado, cada máscara some para o leitor
 * de tela, que ouve "valor oculto" no lugar. Sem máscara, o texto sai como está.
 */
export function MaskedText({ text }: { text: string }): ReactNode {
  const parts = text.split(MASKED_AMOUNT)
  if (parts.length === 1) return text
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && (
        <>
          <span aria-hidden="true">{MASKED_AMOUNT}</span>
          <span className="sr-only">valor oculto</span>
        </>
      )}
      {part}
    </Fragment>
  ))
}

/** O detalhe ou a dica em texto passa pelo `MaskedText`; um nó já montado vai como está. */
const masked = (content: ReactNode) => (typeof content === 'string' ? <MaskedText text={content} /> : content)

/**
 * Com o olho fechado, a seta e a cor ficam e o número vira a máscara; o leitor de tela ouve "valor oculto".
 * `visible` mostra o valor real assim mesmo: é para formulários. `spoken={false}` é para a frase ou o chip que já
 * diz a direção ("Saíram", "Saiu"): o leitor de tela não ouve "saída" de novo.
 */
export function Amount({
  cents,
  tone,
  className,
  visible = false,
  spoken = true,
}: {
  cents: number
  tone?: MoneyTone
  className?: string
  visible?: boolean
  spoken?: boolean
}) {
  const hidden = useValuesHidden() && !visible
  const style = tone && cents !== 0 ? TONES[tone] : undefined
  const arrow = style?.arrow
  return (
    <span className={cn('whitespace-nowrap tabular-nums', style?.className, className)}>
      {arrow && (
        <>
          {spoken && <span className="sr-only">{style.spoken}, </span>}
          <span aria-hidden="true">{arrow}</span>{' '}
        </>
      )}
      {hidden ? (
        <>
          <span aria-hidden="true">{MASKED_AMOUNT}</span>
          <span className="sr-only">valor oculto</span>
        </>
      ) : (
        <span>{formatCentsVisible(arrow ? Math.abs(cents) : cents)}</span>
      )}
    </span>
  )
}

interface StatCardProps {
  title: string
  cents: number
  hint?: ReactNode
  /**
   * `result` segue o sinal (positivo entra, negativo sai, zero fica neutro) e mostra o valor sem sinal; `danger`
   * é uma falta já sem sinal (ex.: "Vai faltar R$ 150,00") e sai como saída.
   */
  tone: 'income' | 'expense' | 'savings' | 'result' | 'danger'
}

export function StatCard({ title, cents, hint, tone }: StatCardProps) {
  const amountTone: MoneyTone | undefined =
    tone === 'result' ? directionOf(cents) : tone === 'danger' ? 'expense' : tone
  return (
    <Card>
      <CardHeader>
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-2xl">
          <Amount cents={cents} tone={amountTone} />
        </CardTitle>
      </CardHeader>
      {hint && <CardContent className="text-xs text-muted-foreground">{masked(hint)}</CardContent>}
    </Card>
  )
}

/** O lugar de um `StatCard` enquanto o número dele não chega: mesmo tamanho, sem texto para o leitor de tela. */
export function StatCardSkeleton() {
  return (
    <Card aria-hidden="true">
      <CardHeader>
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-8 w-36" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-4 w-44" />
      </CardContent>
    </Card>
  )
}

interface ProgressBarProps {
  label: string
  value: number
  max: number
  tone: 'needs' | 'wants' | 'savings' | 'income' | 'neutral' | 'brand' | 'warning'
  /** Passar do máximo é ruim (gasto) ou bom (poupança)? */
  overflowIsBad?: boolean
  detail?: ReactNode
}

/** Barra que mostra quando passa de 100%, coisa que a rosca da planilha não conseguia mostrar. */
export function ProgressBar({ label, value, max, tone, overflowIsBad = true, detail }: ProgressBarProps) {
  const pct = max > 0 ? (value / max) * 100 : value > 0 ? Infinity : 0
  const over = pct > 100
  const fill = {
    needs: 'bg-needs',
    wants: 'bg-wants',
    savings: 'bg-savings',
    income: 'bg-income',
    neutral: 'bg-primary',
    brand: 'bg-brand',
    warning: 'bg-warning-fill',
  }[tone]
  const pctText = Number.isFinite(pct) ? `${pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : 'sem limite'
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span
          className={cn(
            'tabular-nums text-xs',
            over && overflowIsBad ? 'font-semibold text-expense' : 'text-muted-foreground',
          )}
        >
          {pctText}
        </span>
      </div>
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Number.isFinite(pct) ? Math.round(Math.min(pct, 100)) : 100}
        aria-valuetext={pctText}
      >
        <div
          className={cn('h-full rounded-full transition-all motion-grow', over && overflowIsBad ? 'bg-expense' : fill)}
          style={{ width: `${Math.min(Number.isFinite(pct) ? pct : 100, 100)}%` }}
        />
      </div>
      {detail && <p className="text-xs text-muted-foreground">{masked(detail)}</p>}
    </div>
  )
}
