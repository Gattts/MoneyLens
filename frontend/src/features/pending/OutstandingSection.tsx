import { type RefObject, useEffect, useId, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { InvoiceDialog } from '@/features/cards/InvoiceDialog'
import type { ConfirmFixaState } from '@/features/recurring/useConfirmFixa'
import { useCards } from '@/lib/queries'
import type { Card as CardType } from '@/lib/types'

import { CardFixaRow, FixaRow, InvoiceRow } from './PendingRowItems'
import { PENDING_ROWS } from './pending-rows'
import { usePendingRows } from './usePendingRows'

// A última linha da lista fica 4px acima do Ver mais (o gap-1): a área dele começa nesse vão e cresce para baixo, para
// não tomar o toque da linha (spec 8.11: no celular, 44px de alvo).
const MORE_TOUCH = 'relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-top-1 max-md:after:h-11'

/**
 * As Pendências do Resumo: as fixas atrasadas e as de hoje, com "Confirmar", e as faturas vencidas e as que vencem nos
 * próximos 7 dias, com "Marcar como paga". Sem pendência (ou enquanto carrega), não mostra nada. O `confirming` é o
 * mesmo do calendário: uma confirmação em andamento desliga os "Confirmar" dos dois.
 */
export function OutstandingSection({
  today,
  confirming,
  afterEmpty,
}: {
  today: string
  confirming: ConfirmFixaState
  /** Para onde vai o foco quando o "Confirmar" tira a última linha (no Resumo, o dia escolhido do calendário). */
  afterEmpty: RefObject<HTMLElement | null>
}) {
  const heading = useId()
  const pending = usePendingRows(today)
  const cards = useCards()
  const [expanded, setExpanded] = useState(false)
  // Depois do "Ver mais", o botão some e o foco cairia no body: ele vai para a 1ª linha nova, a que estava escondida.
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!expanded) return
    const first = list.current?.children[PENDING_ROWS]
    if (first instanceof HTMLElement) first.focus()
  }, [expanded])
  const [paying, setPaying] = useState<{ card: CardType; month: string } | null>(null)
  // O botão que abriu a janela da fatura: ao fechar, o foco volta para ele (`returnFocusTo`). Se ele saiu da tela (a
  // fatura foi paga), o foco volta a quem o tinha quando a janela abriu, se ainda estiver na tela; se não, vai para o
  // título, como depois de confirmar.
  const payer = useRef<HTMLElement | null>(null)
  // Confirmar tira a linha da lista, e o foco do teclado cairia no body. Quando a lista nova chega, ele vai para o
  // título "Pendências", ou para `afterEmpty` quando a lista acabou; só se o foco se perdeu.
  const title = useRef<HTMLHeadingElement>(null)
  const refocus = useRef(false)
  useEffect(() => {
    if (!refocus.current || confirming.pending) return
    refocus.current = false
    if (document.activeElement && document.activeElement !== document.body) return
    ;(title.current ?? afterEmpty.current)?.focus()
  })
  // O "Ver pendências" da Hoje chega com #pendencias: no celular, o bloco fica abaixo da frase e dos chips. Quando as
  // linhas aparecem, o foco vai ao título, e o bloco vem para a tela só se não estava nela (o `nearest` respeita as
  // margens das duas barras, do scroll-padding do html); no computador, onde ele já aparece, a página não pula. O
  // `replace` tira o # do endereço, para não rolar de novo. Sem pendência ou com erro, nada acontece.
  const section = useRef<HTMLElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const hasRows = !pending.isError && !pending.isPending && (pending.rows?.length ?? 0) > 0
  useEffect(() => {
    if (location.hash !== '#pendencias' || !hasRows) return
    title.current?.focus({ preventScroll: true })
    section.current?.scrollIntoView({ block: 'nearest' })
    void navigate({ pathname: location.pathname, search: location.search }, { replace: true })
  }, [location.hash, location.pathname, location.search, navigate, hasRows])

  function content() {
    if (pending.isError) {
      return (
        <div role="alert" className="flex">
          <Button variant="link" size="sm" className="h-auto self-start p-0" onClick={pending.retry}>
            Não deu para carregar as pendências. Tentar de novo
          </Button>
        </div>
      )
    }
    const rows = pending.rows ?? []
    if (pending.isPending || rows.length === 0) return null
    const shown = expanded ? rows : rows.slice(0, PENDING_ROWS)
    const more = rows.length - shown.length
    const confirm = (fixa: { ruleId: number; name: string; scheduled: string }, date?: string) => {
      refocus.current = true
      void confirming.confirm(fixa, date)
    }
    return (
      <section ref={section} aria-labelledby={heading}>
        <Card>
          <CardHeader>
            <h2 ref={title} id={heading} tabIndex={-1} className="font-heading text-base leading-snug font-medium">
              Pendências
            </h2>
          </CardHeader>
          <CardContent className="flex flex-col gap-1">
            <ul ref={list} aria-labelledby={heading} className="flex flex-col divide-y">
              {shown.map((row) => {
                if (row.kind === 'fixa') {
                  const { fixa } = row
                  return (
                    <FixaRow
                      key={row.key}
                      fixa={fixa}
                      bucket={row.bucket}
                      today={today}
                      disabled={confirming.pending}
                      onConfirm={(date) =>
                        confirm({ ruleId: fixa.rule_id, name: fixa.description, scheduled: fixa.date }, date)
                      }
                    />
                  )
                }
                if (row.kind === 'cardFixa') {
                  const { occurrence } = row
                  return (
                    <CardFixaRow
                      key={row.key}
                      occurrence={occurrence}
                      today={today}
                      disabled={confirming.pending}
                      onConfirm={() =>
                        confirm({
                          ruleId: occurrence.rule_id,
                          name: occurrence.description,
                          scheduled: occurrence.date,
                        })
                      }
                    />
                  )
                }
                return (
                  <InvoiceRow
                    key={row.key}
                    kind={row.kind}
                    item={row.item}
                    card={cards.data?.find((candidate) => candidate.id === row.item.card_id)}
                    onPay={(card, month, opener) => {
                      payer.current = opener
                      setPaying({ card, month })
                    }}
                  />
                )
              })}
            </ul>
            {more > 0 && (
              <Button
                variant="link"
                size="sm"
                className={`h-auto self-start p-0 ${MORE_TOUCH}`}
                onClick={() => setExpanded(true)}
              >
                {more === 1 ? 'Ver mais 1 pendência' : `Ver mais ${more} pendências`}
              </Button>
            )}
          </CardContent>
        </Card>
      </section>
    )
  }

  return (
    <>
      {content()}
      {paying && (
        <InvoiceDialog
          card={paying.card}
          month={paying.month}
          returnFocusTo={payer}
          onClose={() => {
            if (!payer.current?.isConnected) refocus.current = true
            setPaying(null)
          }}
        />
      )}
    </>
  )
}
