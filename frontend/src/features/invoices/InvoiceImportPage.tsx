import { CheckCircle2Icon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Amount, MaskedText } from '@/components/money-display'
import { PageHeader } from '@/components/page'
import { LoadingBlock, QueryError } from '@/components/query-state'
import { Button } from '@/components/ui/button'
import { invoiceTotalText } from '@/features/cards/invoice-status'
import { useSingleFlight } from '@/hooks/useSingleFlight'
import { api } from '@/lib/api'
import { useCards, useCategories, useInvoiceImport, useRefreshData } from '@/lib/queries'
import type { InvoiceImportDetail } from '@/lib/types'

import { IdentifiedSection } from './IdentifiedSection'
import { importDescription, importName, isStatement } from './import-labels'
import { ImportActions } from './ImportActions'
import { SkippedSection } from './SkippedSection'
import { StandbySection } from './StandbySection'

/**
 * Depois de confirmar, o total da fatura no app (o de Cartões) ao lado do impresso. A diferença vem de algo que o
 * banco cobrou e não entrou (uma linha de fora) ou de uma compra lançada à mão nesta fatura. No Inter, o impresso
 * soma também a compra que um estorno da mesma fatura anulou: o servidor manda o total esperado, sem ela.
 */
export function AppTotalCheck({ invoice }: { invoice: InvoiceImportDetail }) {
  const app = invoice.app_total_cents
  if (app === null || app === undefined) return null
  // O servidor de antes não manda o esperado: vale o impresso.
  const expected = invoice.expected_cents ?? invoice.total_cents
  const annulled = invoice.total_cents - expected
  if (app === expected) {
    return (
      <p className="text-sm text-muted-foreground">
        {annulled > 0 ? (
          <>
            Conferido: no app, esta fatura soma <Amount cents={app} />, o total impresso menos{' '}
            <Amount cents={annulled} /> de compras anuladas por estorno.
          </>
        ) : (
          <>
            Conferido: no app, esta fatura soma <Amount cents={app} />, o mesmo do total impresso.
          </>
        )}
      </p>
    )
  }
  return (
    <p className="text-sm text-muted-foreground">
      No app: <Amount cents={app} /> ·{' '}
      {annulled > 0 ? (
        // O esperado vem antes do impresso: com a compra estornada também lançada à mão, o app soma o impresso, e
        // os dois números iguais lado a lado pareciam dizer que bateu.
        <>
          Esperado: <Amount cents={expected} /> (o total impresso,{' '}
          <MaskedText text={invoiceTotalText(invoice.total_cents)} />, menos <Amount cents={annulled} /> de compras
          anuladas por estorno)
        </>
      ) : (
        <>
          Na fatura: <MaskedText text={invoiceTotalText(invoice.total_cents)} />
        </>
      )}{' '}
      ·{' '}
      <span className="font-medium text-warning">
        Diferença: <Amount cents={Math.abs(app - expected)} />
      </span>
      . Confira as linhas que ficaram de fora (créditos sem compra e standby também contam aqui) e as compras lançadas à
      mão nesta fatura.
      {annulled > 0 &&
        app === invoice.total_cents &&
        ' Se você lançou à mão uma compra que o estorno anulou, apague esse lançamento.'}
    </p>
  )
}

function DeleteDialog({
  invoice,
  open,
  onOpenChange,
}: {
  invoice: InvoiceImportDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const refresh = useRefreshData()
  const [pending, setPending] = useState(false)
  const confirmed = Boolean(invoice.confirmed_at)
  const noun = isStatement(invoice) ? 'deste extrato' : 'desta fatura'

  async function remove() {
    setPending(true)
    try {
      await api.invoices.remove(invoice.id)
      toast.success(confirmed ? 'Importação desfeita.' : 'Leitura descartada.')
      void refresh()
      void navigate('/faturas')
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Não foi possível concluir.')
      setPending(false)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      pending={pending}
      title={confirmed ? 'Desfazer importação?' : 'Descartar leitura?'}
      description={
        confirmed
          ? isStatement(invoice)
            ? 'Os lançamentos criados por este extrato serão apagados.'
            : 'Os lançamentos criados por esta fatura, inclusive parcelas futuras, serão apagados.'
          : `Nada ${noun} foi lançado ainda. Você pode importar o arquivo de novo depois.`
      }
      actions={[{ label: confirmed ? 'Desfazer' : 'Descartar', destructive: true, onConfirm: () => remove() }]}
    />
  )
}

export function InvoiceImportPage() {
  const id = Number(useParams().id)
  const invoice = useInvoiceImport(id)
  const categories = useCategories()
  const cards = useCards()
  const refresh = useRefreshData()
  const [deleting, setDeleting] = useState(false)
  const confirming = useSingleFlight()

  function confirm() {
    const launches = invoice.data?.lines.some((line) => line.status === 'identified') ?? false
    void confirming.run(async () => {
      try {
        await api.invoices.confirm(id)
        toast.success(launches ? 'Lançamentos criados.' : 'Fatura confirmada.')
        void refresh()
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : 'Não foi possível confirmar.')
      }
    })
  }

  if (invoice.isError || categories.isError) {
    return <QueryError error={invoice.error ?? categories.error} onRetry={() => void refresh()} />
  }
  if (invoice.isPending || categories.isPending) return <LoadingBlock rows={4} />

  const data = invoice.data
  const cardName = cards.data?.find((card) => card.id === data.card_id)?.name
  const statement = isStatement(data)
  const onChanged = () => void refresh()
  return (
    <>
      <PageHeader
        title={importName(data, cardName)}
        description={importDescription(data)}
        actions={
          <ImportActions
            invoice={data}
            busy={confirming.pending}
            onConfirm={confirm}
            onDelete={() => setDeleting(true)}
          />
        }
      />
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CheckCircle2Icon className="size-4 text-emerald-600" aria-hidden />
        {statement
          ? 'Soma confere com os totais impressos no extrato.'
          : data.confirmed_at
            ? // Depois de confirmar, a conferência do app vem logo abaixo: este texto fala só da leitura do PDF.
              'A leitura bate com o total impresso na fatura.'
            : 'Soma confere com o total impresso na fatura.'}
        {data.confirmed_at && (statement ? ' Extrato confirmado.' : ' Fatura confirmada.')}
      </p>
      <AppTotalCheck invoice={data} />
      <IdentifiedSection lines={data.lines} categories={categories.data} onChanged={onChanged} />
      <StandbySection lines={data.lines} categories={categories.data} onChanged={onChanged} />
      <SkippedSection lines={data.lines} cards={cards.data ?? []} investment={data.investment} onChanged={onChanged} />
      <Button asChild variant="link" className="self-start px-0">
        <Link to="/faturas">Voltar para as importações</Link>
      </Button>
      <DeleteDialog invoice={data} open={deleting} onOpenChange={setDeleting} />
    </>
  )
}
