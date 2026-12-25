import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { MaskedText } from '@/components/money-display'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormDialog } from '@/components/FormDialog'
import { Badge } from '@/components/ui/badge'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { InvoiceDialog } from '@/features/cards/InvoiceDialog'
import { RecurringForm, type RecurringDraft } from '@/features/recurring/RecurringForm'
import { api } from '@/lib/api'
import { currentMonth, formatDate, formatDayMonth } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { keys, useCards, useCategories, useRefreshData } from '@/lib/queries'
import type { Notice, RecurringInput } from '@/lib/types'
import { cn } from '@/lib/utils'

import { AlertsPanelContext } from './alerts-context'
import { bellMessage, useBellItems } from './bell-items'
import { NoticeActions, type NoticeAction } from './NoticeActions'

/** Um painel lateral só, montado uma vez no layout; o sino (computador e celular) e o Painel o abrem. */
export function AlertsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [action, setAction] = useState<NoticeAction | null>(null)
  const bell = useBellItems()
  const queryClient = useQueryClient()

  // A fatura e o formulário de fixa abrem no lugar do painel; a confirmação da duplicada abre por cima dele.
  function handle(next: NoticeAction) {
    if (next.type !== 'duplicate') setOpen(false)
    setAction(next.type === 'leave' ? null : next)
  }

  // Ao abrir, os não lidos ficam marcados como "Novo" nesta abertura e viram lidos no servidor.
  const context = useMemo(
    () => ({
      open: () => {
        setFresh(new Set(bell.items.filter((item) => item.unread).map((item) => item.key)))
        setOpen(true)
        if (bell.hasUnreadAlerts) {
          void api.alerts.read().then((data) => queryClient.setQueryData(keys.alerts, data))
        }
        if (bell.hasUnreadNotices) {
          void api.notices.read().then((data) => queryClient.setQueryData(keys.notices, data))
        }
      },
    }),
    [bell, queryClient],
  )

  return (
    <AlertsPanelContext.Provider value={context}>
      {children}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="flex w-80 flex-col gap-4 p-4 sm:w-96">
          <SheetHeader className="p-0">
            <SheetTitle>Avisos</SheetTitle>
            <SheetDescription>
              Lembretes de vencimento, cobranças para conferir, quanto vai sobrar e alertas dos tetos.
            </SheetDescription>
          </SheetHeader>
          {bell.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum aviso ainda.</p>
          ) : (
            <ul className="flex flex-col gap-3 overflow-y-auto">
              {bell.items.map((item) => {
                const resolved = item.type === 'notice' && item.notice.closed_at !== null
                return (
                  <li
                    key={item.key}
                    className={cn(
                      'flex flex-col gap-1 rounded-lg border p-3 text-sm',
                      resolved && 'text-muted-foreground',
                    )}
                  >
                    <span>
                      <MaskedText text={bellMessage(item)} />
                    </span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {formatDate(item.createdAt.slice(0, 10))}
                      {fresh.has(item.key) && <Badge variant="secondary">Novo</Badge>}
                      {resolved && <Badge variant="outline">Resolvido</Badge>}
                    </span>
                    {item.type === 'notice' && <NoticeActions notice={item.notice} onAction={handle} />}
                  </li>
                )
              })}
            </ul>
          )}
        </SheetContent>
      </Sheet>
      {action?.type === 'pay' && (
        <InvoiceDialog card={action.card} month={action.month} onClose={() => setAction(null)} />
      )}
      {action?.type === 'fixa' && <FixaDialog draft={action.draft} onClose={() => setAction(null)} />}
      {action?.type === 'duplicate' && <DuplicateDialog notice={action.notice} onClose={() => setAction(null)} />}
    </AlertsPanelContext.Provider>
  )
}

function FixaDialog({ draft, onClose }: { draft: RecurringDraft; onClose: () => void }) {
  const categories = useCategories()
  const cards = useCards()
  const refresh = useRefreshData()

  async function save(body: RecurringInput) {
    await api.recurring.create(body)
    toast.success('Fixa criada.')
    void refresh()
    onClose()
  }

  return (
    <FormDialog open onOpenChange={(open) => !open && onClose()} title="Nova fixa">
      {categories.data && cards.data && (
        <RecurringForm
          categories={categories.data}
          cards={cards.data}
          draft={draft}
          defaultMonth={currentMonth()}
          onSubmit={save}
          onCancel={onClose}
        />
      )}
    </FormDialog>
  )
}

/** "É duplicada": exclui o lançamento mais novo do par, depois de confirmar. */
function DuplicateDialog({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const refresh = useRefreshData()
  const day = formatDayMonth(notice.data.dates?.[1] ?? '')
  const charge = `${notice.data.description ?? ''} ${formatCents(notice.data.amount_cents ?? 0)}`
  const newest = notice.data.transaction_ids?.[1]

  async function remove() {
    if (newest == null) return
    try {
      await api.transactions.remove(newest)
      toast.success('Lançamento excluído.')
      void refresh()
      onClose()
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Não foi possível excluir.')
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Excluir uma das duas cobranças de ${day}?`}
      description={`Fica só uma cobrança de ${charge}.`}
      actions={[{ label: 'Excluir', destructive: true, onConfirm: remove }]}
    />
  )
}
