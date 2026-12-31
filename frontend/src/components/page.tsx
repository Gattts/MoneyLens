import { InfoIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { MaskedText } from '@/components/money-display'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatMonthName } from '@/lib/dates'
import { cn } from '@/lib/utils'

/** Estrutura das páginas: cabeçalho e cartões de seção (o mês fica na barra do topo, em layout/MonthPill). */

/**
 * O cabeçalho das páginas. Com frase: um rótulo pequeno em versalete (o h1 com o nome da página e, quando houver, o
 * mês) e a frase grande logo abaixo, com os chips embaixo dela. Sem frase, fica o título simples, com a descrição.
 * As ações ficam à direita no computador e embaixo no celular. Numa página que junta seções (o Planejamento), cada
 * seção usa o mesmo cabeçalho com `level={2}`; o `headingId` deixa o título receber o foco pelo código, na chegada.
 */
export function PageHeader({
  title,
  month,
  sentence,
  chips,
  description,
  actions,
  level = 1,
  headingId,
}: {
  title: string
  month?: string
  sentence?: ReactNode
  chips?: ReactNode
  description?: string
  actions?: ReactNode
  level?: 1 | 2
  headingId?: string
}) {
  const Heading = level === 2 ? 'h2' : 'h1'
  // O título só recebe o foco pelo código, na chegada: não é interativo, então fica sem o anel.
  const focusable = headingId ? { id: headingId, tabIndex: -1 } : {}
  const focusClass = headingId ? 'outline-none' : undefined
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        {sentence ? (
          <>
            <div className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
              <Heading className={cn('inline', focusClass)} {...focusable}>
                {title}
              </Heading>
              {month && <span> · {formatMonthName(month)}</span>}
            </div>
            <p className="text-2xl font-extrabold tracking-tight md:text-3xl">{sentence}</p>
          </>
        ) : (
          <>
            <Heading className={cn('text-2xl font-extrabold tracking-tight md:text-3xl', focusClass)} {...focusable}>
              {title}
            </Heading>
            {description && (
              <p className="text-sm text-muted-foreground">
                <MaskedText text={description} />
              </p>
            )}
          </>
        )}
        {chips && <div className="flex flex-wrap items-center gap-2 pt-1">{chips}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

/** O lugar da frase enquanto o número dela não chega: o cabeçalho não pula quando ela aparece. */
export function SentenceSkeleton() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-8 w-72 max-w-full animate-pulse rounded-md bg-muted align-middle"
    />
  )
}

/**
 * O lugar de `count` chips enquanto o número deles não chega: do mesmo tamanho, para a fileira não empurrar a página
 * quando entrar, e sem nada para o leitor de tela.
 */
export function ChipsSkeleton({ count }: { count: number }) {
  return (
    <span aria-hidden="true" className="contents">
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          data-slot="chip-skeleton"
          className="inline-block h-[1.625rem] w-32 animate-pulse rounded-full border bg-muted"
        />
      ))}
    </span>
  )
}

const CHIP_TONES = {
  income: 'border-income/30 text-income',
  expense: 'border-expense/30 text-expense',
  warning: 'border-warning-fill/40 bg-warning-fill/10 text-warning',
}

/** Um número de apoio logo abaixo da frase do título ("Entrou ↑ R$ 7.200,00"). */
export function Chip({ children, tone }: { children: ReactNode; tone?: 'income' | 'expense' | 'warning' }) {
  return (
    <span
      data-slot="chip"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border bg-card/70 px-2.5 py-1 text-xs font-semibold',
        tone ? CHIP_TONES[tone] : 'text-foreground',
      )}
    >
      {children}
    </span>
  )
}

/** Um aviso que explica a página, logo abaixo do cabeçalho; continua lá com ou sem a frase. */
export function InfoNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border bg-background p-3 text-sm text-muted-foreground">
      <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

export function SectionCard({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <CardTitle>{title}</CardTitle>
          {description && (
            <CardDescription>
              <MaskedText text={description} />
            </CardDescription>
          )}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
