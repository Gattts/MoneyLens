import { useId } from 'react'

import { Amount } from '@/components/money-display'
import { RowActions } from '@/components/RowActions'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { paymentLabel } from '@/features/entries/entry-rules'
import { formatDayMonth, monthOf } from '@/lib/dates'
import { entryTone } from '@/lib/money'
import type { Card as CreditCard, Category, Goal, Transaction } from '@/lib/types'

import { groupByDay } from './by-day'

interface TransactionsByDayProps {
  rows: Transaction[]
  categories: Category[]
  cards: CreditCard[]
  goals: Goal[]
  /** O dia de hoje no aparelho ("2026-12-31"): diz qual dia é "Hoje" e qual é "Ontem". */
  today: string
  onEdit: (transaction: Transaction) => void
  onDelete: (transaction: Transaction) => void
}

function sumOf(rows: Transaction[], tone: ReturnType<typeof entryTone>) {
  return rows.filter((row) => entryTone(row) === tone).reduce((sum, row) => sum + row.amount_cents, 0)
}

/**
 * Os lançamentos do mês separados por dia, como um extrato: cada dia é uma seção com o título ("Hoje", "Ontem" ou
 * "Segunda-feira, 28 de dezembro") e quanto saiu nele, e uma lista com as linhas. Cada linha tem a descrição com as
 * marcas, a categoria e o pagamento embaixo, o valor e os botões de editar e excluir. Embaixo, os totais listados.
 */
export function TransactionsByDay({ rows, categories, cards, goals, today, onEdit, onDelete }: TransactionsByDayProps) {
  const prefix = useId()
  const invested = sumOf(rows, 'savings')
  const categoryById = new Map(categories.map((category) => [category.id, category]))
  const goalById = new Map(goals.map((goal) => [goal.id, goal]))
  return (
    <div className="flex flex-col gap-6">
      {groupByDay(rows, today).map((day) => {
        const heading = `${prefix}-${day.date}`
        return (
          <section key={day.date} aria-labelledby={heading} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3 px-1">
              <h2 id={heading} className="text-sm font-semibold">
                {day.label}
              </h2>
              {day.total && (
                // Inteiro numa linha: no celular estreito, quem quebra é o nome do dia, e não "saiu" longe do valor.
                <span className="shrink-0 text-sm whitespace-nowrap text-muted-foreground">
                  {day.total.kind === 'expense' ? 'saiu' : 'entrou'} <Amount cents={day.total.cents} spoken={false} />
                </span>
              )}
            </div>
            <Card className="py-0">
              <CardContent className="px-0">
                <ul aria-labelledby={heading} className="flex flex-col divide-y">
                  {day.rows.map((transaction) => {
                    const category = categoryById.get(transaction.category_id)
                    const categoryText = category ? `${category.icon} ${category.name}`.trim() : '—'
                    const payment = paymentLabel(transaction.payment_method, transaction.card_id, cards)
                    const goal = transaction.goal_id ? goalById.get(transaction.goal_id) : undefined
                    return (
                      <li key={transaction.id} className="flex items-center gap-3 py-2 pr-2 pl-4">
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium [overflow-wrap:anywhere]">{transaction.description}</span>
                            {transaction.installment_total && (
                              <Badge variant="outline">
                                {transaction.installment_number}/{transaction.installment_total}
                              </Badge>
                            )}
                            {transaction.recurring_rule_id && <Badge variant="secondary">Fixa</Badge>}
                            {transaction.payment_date && transaction.payment_month !== monthOf(transaction.date) && (
                              <Badge variant="outline">paga em {formatDayMonth(transaction.payment_date)}</Badge>
                            )}
                            {goal && <Badge variant="secondary">{`${goal.icon} ${goal.name}`.trim()}</Badge>}
                          </div>
                          <span className="text-xs text-muted-foreground">{`${categoryText} · ${payment}`}</span>
                        </div>
                        <Amount cents={transaction.amount_cents} tone={entryTone(transaction)} />
                        <RowActions
                          label={transaction.description}
                          onEdit={() => onEdit(transaction)}
                          onDelete={() => onDelete(transaction)}
                          touch
                        />
                      </li>
                    )
                  })}
                </ul>
              </CardContent>
            </Card>
          </section>
        )
      })}
      {/* Os totais quebram a linha: no celular, eles não esticam a página nem levam os valores para fora da tela. */}
      <div data-listed-totals className="flex flex-wrap justify-end gap-x-4 gap-y-1 px-1 text-sm">
        <span className="whitespace-nowrap">
          Receitas listadas: <Amount cents={sumOf(rows, 'income')} tone="income" />
        </span>
        <span className="whitespace-nowrap">
          Despesas listadas: <Amount cents={sumOf(rows, 'expense')} tone="expense" />
        </span>
        {invested > 0 && (
          <span className="whitespace-nowrap">
            Investimentos listados: <Amount cents={invested} tone="savings" />
          </span>
        )}
      </div>
    </div>
  )
}
