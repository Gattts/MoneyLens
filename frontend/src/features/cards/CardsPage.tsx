import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  KeyRoundIcon,
  PencilIcon,
  PlusIcon,
  ReceiptIcon,
  Trash2Icon,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Amount, MaskedText, ProgressBar } from '@/components/money-display'
import { Chip, InfoNote, PageHeader, SentenceSkeleton } from '@/components/page'
import { LoadingBlock, QueryError } from '@/components/query-state'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormDialog } from '@/components/FormDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { useEditor, useQuickAction, useRemove } from '@/hooks/useCrud'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { formatDate } from '@/lib/dates'
import { directionOf } from '@/lib/money'
import { useCards, useRefreshData } from '@/lib/queries'
import type { Card as CreditCard, CardInput } from '@/lib/types'

import { CardForm } from './CardForm'
import { cardsInvoiceTotal } from './cards-summary'
import { invoiceStatusText, invoiceTotalText } from './invoice-status'
import { InvoiceDialog } from './InvoiceDialog'
import { limitDetail } from './limit-text'

/** A fatura é saída: com compras, ↓ vermelho; com mais crédito que compras, ↑ verde; zerada, neutra. */
const invoiceTone = (cents: number) => directionOf(-cents)

function toInput(card: CreditCard): CardInput {
  return {
    name: card.name,
    limit_cents: card.limit_cents,
    closing_day: card.closing_day,
    due_day: card.due_day,
    archived: card.archived,
    paid_by_other: card.paid_by_other,
  }
}

export function CardsPage() {
  const cards = useCards()
  const refresh = useRefreshData()

  const forgetting = useSingleFlight()
  function forgetPassword(card: CreditCard) {
    void forgetting.run(async () => {
      try {
        await api.cards.forgetInvoicePassword(card.id)
        toast.success('Senha esquecida.')
        void refresh()
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : 'Não foi possível esquecer a senha.')
      }
    })
  }
  const editor = useEditor<CreditCard>()
  const removal = useRemove<CreditCard>(api.cards.remove, 'Cartão excluído.')
  const archive = useQuickAction(
    (card: CreditCard) => api.cards.update(card.id, { ...toInput(card), archived: !card.archived }),
    (card) => (card.archived ? `“${card.name}” voltou para a lista.` : `“${card.name}” arquivado.`),
  )
  const [invoiceCard, setInvoiceCard] = useState<CreditCard | null>(null)
  // A frase e os chips contam os cartões da lista sem os arquivados, que a pessoa escondeu de propósito.
  const active = cards.data?.filter((card) => !card.archived) ?? []
  const invoices = cardsInvoiceTotal(active)

  async function save(body: CardInput) {
    if (editor.item) await api.cards.update(editor.item.id, body)
    else await api.cards.create(body)
    toast.success(editor.item ? 'Cartão atualizado.' : 'Cartão cadastrado.')
    void refresh()
    editor.setOpen(false)
  }

  return (
    <>
      <PageHeader
        title="Cartões"
        description="Faturas calculadas pelo dia de fechamento de cada cartão."
        sentence={
          cards.isPending ? (
            <SentenceSkeleton />
          ) : (
            active.length > 0 && (
              <>
                As faturas atuais somam <Amount cents={invoices} tone={invoiceTone(invoices)} />.
              </>
            )
          )
        }
        chips={
          active.length > 0 &&
          active.map((card) => (
            <Chip key={card.id}>
              {card.name}{' '}
              <Amount cents={card.current_invoice.total_cents} tone={invoiceTone(card.current_invoice.total_cents)} />
            </Chip>
          ))
        }
        actions={
          <Button onClick={editor.create}>
            <PlusIcon /> Novo cartão
          </Button>
        }
      />
      <InfoNote>
        Não lance o pagamento da fatura como despesa: cada compra no cartão já conta como gasto no mês em que a fatura
        vence.
      </InfoNote>
      {cards.isError ? (
        <QueryError error={cards.error} onRetry={() => void cards.refetch()} />
      ) : cards.isPending ? (
        <LoadingBlock rows={3} />
      ) : cards.data.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Nenhum cartão cadastrado</EmptyTitle>
            <EmptyDescription>
              Cadastre o limite e os dias de fechamento e vencimento para acompanhar as faturas.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={editor.create}>
            <PlusIcon /> Novo cartão
          </Button>
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {cards.data.map((card) => (
            <Card key={card.id} className={card.archived ? 'opacity-70' : undefined}>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle>{card.name}</CardTitle>
                {card.archived && <Badge variant="secondary">Arquivado</Badge>}
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <ProgressBar
                  label="Limite usado"
                  value={Math.max(card.used_cents, 0)} // com crédito sobrando, nada do limite está usado
                  max={card.limit_cents}
                  tone="neutral"
                  detail={limitDetail(card)}
                />
                <div className="rounded-lg bg-muted/60 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span>Fatura atual</span>
                    <Badge variant="outline">
                      <MaskedText text={invoiceStatusText(card.current_invoice)} />
                    </Badge>
                  </div>
                  <p className="mt-1 text-xl font-semibold tabular-nums">
                    <MaskedText text={invoiceTotalText(card.current_invoice.total_cents)} />
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Fecha em {formatDate(card.current_invoice.closing_date)} · vence em{' '}
                    {formatDate(card.current_invoice.due_date)}
                  </p>
                </div>
              </CardContent>
              {card.has_invoice_password && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <KeyRoundIcon className="size-4" aria-hidden /> Senha da fatura salva
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={forgetting.pending}
                    onClick={() => forgetPassword(card)}
                  >
                    Esquecer senha
                  </Button>
                </div>
              )}
              <CardFooter className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setInvoiceCard(card)}>
                  <ReceiptIcon /> Ver faturas
                </Button>
                <Button variant="ghost" size="sm" onClick={() => editor.edit(card)}>
                  <PencilIcon /> Editar
                </Button>
                <Button variant="ghost" size="sm" disabled={archive.isPending} onClick={() => archive.mutate(card)}>
                  {card.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}{' '}
                  {card.archived ? 'Desarquivar' : 'Arquivar'}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => removal.ask(card)}>
                  <Trash2Icon /> Excluir
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <FormDialog
        open={editor.open}
        onOpenChange={editor.setOpen}
        title={editor.item ? 'Editar cartão' : 'Novo cartão'}
      >
        <CardForm
          key={editor.item?.id ?? 'novo'}
          initial={editor.item}
          onSubmit={save}
          onCancel={() => editor.setOpen(false)}
        />
      </FormDialog>

      {invoiceCard && <InvoiceDialog card={invoiceCard} onClose={() => setInvoiceCard(null)} />}

      <ConfirmDialog
        open={removal.target !== null}
        onOpenChange={(open) => !open && removal.dismiss()}
        title={`Excluir o cartão “${removal.target?.name ?? ''}”?`}
        description="Só é possível excluir um cartão sem compras. Se ele tiver histórico, arquive-o para escondê-lo."
        pending={removal.pending}
        actions={[{ label: 'Excluir', destructive: true, onConfirm: removal.confirm }]}
      />
    </>
  )
}
