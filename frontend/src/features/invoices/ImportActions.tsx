import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { InvoiceImportDetail } from '@/lib/types'

import { isStatement } from './import-labels'

/**
 * Confirmar e descartar a leitura, ou desfazer depois de confirmar. A fatura do cartão sempre pode ser confirmada:
 * mesmo sem nada novo para lançar, a confirmação põe na fatura importada as compras que você já tinha lançado.
 */
export function ImportActions({
  invoice,
  busy,
  onConfirm,
  onDelete,
}: {
  invoice: InvoiceImportDetail
  busy: boolean
  onConfirm: () => void
  onDelete: () => void
}) {
  const identified = invoice.lines.filter((line) => line.status === 'identified').length
  if (invoice.confirmed_at) {
    return (
      <Button variant="outline" onClick={onDelete}>
        Desfazer importação
      </Button>
    )
  }
  return (
    <>
      {(identified > 0 || !isStatement(invoice)) && (
        <Button disabled={busy} onClick={onConfirm}>
          {busy && <Spinner />}
          {identified > 0 ? `Confirmar ${identified}` : 'Confirmar fatura'}
        </Button>
      )}
      <Button variant="outline" disabled={busy} onClick={onDelete}>
        Descartar leitura
      </Button>
    </>
  )
}
