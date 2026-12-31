import { useMutation } from '@tanstack/react-query'
import { FileTextIcon, PlusIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Amount } from '@/components/money-display'
import { Chip, PageHeader, SentenceSkeleton } from '@/components/page'
import { LoadingBlock, QueryError } from '@/components/query-state'
import { ConfirmDialog, type ConfirmAction } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useMonthParam } from '@/hooks/usePeriodParams'
import { api } from '@/lib/api'
import { currentMonth, formatDate, formatMonthLabel, formatMonthName, todayIso } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { useCards, useCategories, useGoals, useMonthSummary, useRefreshData, useTransactions } from '@/lib/queries'
import type { Transaction } from '@/lib/types'

import { TransactionDialog } from './TransactionDialog'
import { type FilterValues, TransactionFilters } from './TransactionFilters'
import { TransactionsByDay } from './TransactionsByDay'
import { transactionTotals } from './totals'

type DeleteScope = 'one' | 'installments'

function describeForDeletion(transaction: Transaction) {
  const lines = [
    `“${transaction.description}” de ${formatCents(transaction.amount_cents)} em ${formatDate(transaction.date)}.`,
  ]
  if (transaction.installment_total) lines.push(`Esta compra foi parcelada em ${transaction.installment_total}×.`)
  if (transaction.recurring_rule_id) lines.push('A fixa volta a aparecer como pendente neste mês.')
  return lines.join(' ')
}

export function TransactionsPage() {
  const [month] = useMonthParam()
  const [filters, setFilters] = useState<FilterValues>({ search: '', kind: '', categoryId: '' })
  const query = useDebouncedValue(filters.search.trim())
  const transactions = useTransactions({
    month,
    q: query || undefined,
    kind: filters.kind || undefined,
    category_id: filters.categoryId ? Number(filters.categoryId) : undefined,
  })
  // A frase e os chips contam o mês inteiro, pela data, sem os filtros (é a mesma consulta da lista sem filtro). O
  // resumo do mês conta pelo pagamento e não serve aqui; dele só sai quantas fixas faltam confirmar. O aporte na
  // Poupança não é saída: fica no chip "Investido".
  const monthList = useTransactions({ month })
  const totals = monthList.data && !monthList.isPlaceholderData ? transactionTotals(monthList.data) : null
  // Num mês que ainda vem, a frase diz só o que já está lançado para ele (as fixas entram depois de confirmadas;
  // quanto vai sair fica com o resumo do mês), e os chips falam do mês inteiro.
  const future = month > currentMonth()
  const labels = future
    ? { income: 'Entradas', expense: 'Saídas', savings: 'Investimentos' }
    : { income: 'Entrou', expense: 'Saiu', savings: 'Investido' }
  // Trocando de mês, o resumo anterior fica na tela até o novo chegar: o chip das fixas espera por ele, como a frase.
  const summary = useMonthSummary(month)
  const pendingFixas = summary.isPlaceholderData ? 0 : (summary.data?.pending.length ?? 0)
  const categories = useCategories()
  const cards = useCards()
  const goals = useGoals()
  const refresh = useRefreshData()

  const [editing, setEditing] = useState<Transaction | undefined>()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState<Transaction | null>(null)
  const remove = useMutation({
    mutationFn: ({ id, scope }: { id: number; scope: DeleteScope }) => api.transactions.remove(id, scope),
    onSuccess: () => {
      toast.success('Lançamento excluído.')
      setDeleting(null)
      void refresh()
    },
    onError: (error) => toast.error(error.message),
  })

  const rows = transactions.data ?? []
  const filtering = Boolean(query || filters.kind || filters.categoryId)

  function openDialog(transaction?: Transaction) {
    setEditing(transaction)
    setDialogOpen(true)
  }

  function deleteActions(transaction: Transaction): ConfirmAction[] {
    // A Promise faz o ConfirmDialog travar até o fim; o erro já vira aviso no onError.
    const removeWith = (scope: DeleteScope) => () =>
      remove.mutateAsync({ id: transaction.id, scope }).catch(() => undefined)
    if (!transaction.installment_total) return [{ label: 'Excluir', destructive: true, onConfirm: removeWith('one') }]
    return [
      { label: 'Só esta parcela', onConfirm: removeWith('one') },
      { label: 'Todas as parcelas', destructive: true, onConfirm: removeWith('installments') },
    ]
  }

  return (
    <>
      <PageHeader
        title="Lançamentos"
        month={month}
        sentence={
          monthList.isError ? undefined : !totals ? (
            <SentenceSkeleton />
          ) : totals.expenseCents === 0 ? (
            future ? (
              `Nenhuma saída lançada para ${formatMonthName(month)}.`
            ) : (
              `Nenhuma saída em ${formatMonthName(month)}.`
            )
          ) : future ? (
            <>
              Saídas lançadas para {formatMonthName(month)}:{' '}
              <Amount cents={totals.expenseCents} tone="expense" spoken={false} />.
            </>
          ) : (
            <>
              Saíram <Amount cents={totals.expenseCents} tone="expense" spoken={false} /> em {formatMonthName(month)}.
            </>
          )
        }
        chips={
          totals && (
            <>
              <Chip>
                {labels.income}{' '}
                <Amount
                  cents={totals.incomeCents}
                  tone={totals.incomeCents > 0 ? 'income' : undefined}
                  spoken={false}
                />
              </Chip>
              <Chip>
                {labels.expense}{' '}
                <Amount
                  cents={totals.expenseCents}
                  tone={totals.expenseCents > 0 ? 'expense' : undefined}
                  spoken={false}
                />
              </Chip>
              {totals.savingsCents > 0 && (
                <Chip>
                  {labels.savings} <Amount cents={totals.savingsCents} tone="savings" />
                </Chip>
              )}
              {pendingFixas > 0 && <Chip>Fixas a confirmar {pendingFixas}</Chip>}
            </>
          )
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/faturas">
                <FileTextIcon aria-hidden /> Importar fatura
              </Link>
            </Button>
            <Button onClick={() => openDialog()}>
              <PlusIcon /> Novo lançamento
            </Button>
          </>
        }
      />

      <TransactionFilters values={filters} categories={categories.data ?? []} onChange={setFilters} />

      {transactions.isError ? (
        <QueryError error={transactions.error} onRetry={() => void transactions.refetch()} />
      ) : transactions.isPending ? (
        <LoadingBlock rows={6} />
      ) : rows.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              {filtering ? 'Nada encontrado com esses filtros' : `Nenhum lançamento em ${formatMonthLabel(month)}`}
            </EmptyTitle>
            <EmptyDescription>
              {filtering ? 'Tente outra busca ou limpe os filtros.' : 'Registre o primeiro gasto ou receita do mês.'}
            </EmptyDescription>
          </EmptyHeader>
          {!filtering && (
            <Button onClick={() => openDialog()}>
              <PlusIcon /> Novo lançamento
            </Button>
          )}
        </Empty>
      ) : (
        <TransactionsByDay
          rows={rows}
          categories={categories.data ?? []}
          cards={cards.data ?? []}
          goals={goals.data ?? []}
          today={todayIso()}
          onEdit={openDialog}
          onDelete={setDeleting}
        />
      )}

      <TransactionDialog open={dialogOpen} onOpenChange={setDialogOpen} transaction={editing} month={month} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Excluir lançamento?"
        description={deleting ? describeForDeletion(deleting) : ''}
        pending={remove.isPending}
        actions={deleting ? deleteActions(deleting) : []}
      />
    </>
  )
}
