import { toast } from 'sonner'

import { LoadingBlock, QueryError } from '@/components/query-state'
import { FormDialog } from '@/components/FormDialog'
import { api } from '@/lib/api'
import { currentMonth, todayIso } from '@/lib/dates'
import { useCards, useCategories, useGoals, useRefreshData } from '@/lib/queries'
import type { Transaction, TransactionCreate } from '@/lib/types'

import type { TransactionFormValues } from './schema'
import { TransactionForm } from './TransactionForm'

interface TransactionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  transaction?: Transaction
  /** Mês aberto na tela: um lançamento novo começa com a data de hoje ou com o 1º dia desse mês. */
  month: string
  /** Um lançamento novo que começa de um rascunho (o "Corrigir" do "Entendi assim"). */
  draft?: TransactionFormValues
  /** Chamada depois de criar (e não de editar), com o aviso já dado. */
  onSaved?: () => void
}

export function TransactionDialog({ open, onOpenChange, transaction, month, draft, onSaved }: TransactionDialogProps) {
  const categories = useCategories(open)
  const cards = useCards(open)
  const goals = useGoals(open)
  const refresh = useRefreshData()
  const defaultDate = month === currentMonth() ? todayIso() : `${month}-01`

  async function save(payload: TransactionCreate) {
    if (transaction) {
      await api.transactions.update(transaction.id, payload)
      // Como no servidor: a parcela que estava em outra fatura e mudou de data volta, com as seguintes, à da data.
      const back = transaction.installment_group && transaction.invoice_month && payload.date !== transaction.date
      toast.success(
        back
          ? 'Lançamento atualizado. Ela e as parcelas seguintes voltaram à fatura da data.'
          : 'Lançamento atualizado.',
      )
    } else {
      const created = await api.transactions.create(payload)
      toast.success(created.length > 1 ? `Compra lançada em ${created.length} parcelas.` : 'Lançamento salvo.')
    }
    void refresh()
    onOpenChange(false)
    if (!transaction) onSaved?.()
  }

  const error = categories.error ?? cards.error ?? goals.error
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={transaction ? 'Editar lançamento' : 'Novo lançamento'}
      // Aberta pelo "Corrigir": cancelada, o card volta, e o foco com ele, no botão.
      returnFocus={Boolean(draft) && !transaction}
    >
      {error ? (
        <QueryError error={error} />
      ) : !categories.data || !cards.data || !goals.data ? (
        <LoadingBlock rows={5} />
      ) : (
        <TransactionForm
          key={transaction?.id ?? (draft ? 'rascunho' : 'novo')}
          categories={categories.data}
          cards={cards.data}
          goals={goals.data}
          initial={transaction}
          defaultDate={defaultDate}
          draft={transaction ? undefined : draft}
          onSubmit={save}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </FormDialog>
  )
}
