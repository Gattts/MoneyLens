import { useId } from 'react'
import { Link } from 'react-router'

import { Amount } from '@/components/money-display'
import { LoadingBlock } from '@/components/query-state'
import { Button } from '@/components/ui/button'
import { negativeText } from '@/features/dashboard/leftover-labels'
import { transactionTotals } from '@/features/transactions/totals'
import { formatDayMonth, monthOf } from '@/lib/dates'
import { entryTone } from '@/lib/money'
import { useLeftover, useTransactions } from '@/lib/queries'

import { entriesOn, latestEntries } from './money-card'

// No celular, alvo de toque de pelo menos 44px (spec 8.11). Os botões crescem até 44px de altura; os links ganham a
// área por um ::after de 44px centrado neles, sem mudar o desenho. No computador, o card segue compacto.
const TOUCH = 'max-md:min-h-11'
const LINK_TOUCH =
  'relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2'
const LINK = `${LINK_TOUCH} rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50`

/**
 * O card Dinheiro da Hoje: o saldo de hoje, as somas do dia, o que ainda sai até a véspera do salário e os lançados
 * hoje. O que resolver fica nas Pendências do Resumo (a Hoje só avisa quantas são). Busca os dados ele mesmo, com as
 * queries de sempre.
 */
export function MoneyCard({ today, onOpenBalance }: { today: string; onOpenBalance: () => void }) {
  const heading = useId()
  const latestHeading = useId()
  const leftover = useLeftover()
  const transactions = useTransactions({ month: monthOf(today) })

  function body() {
    if (leftover.isError || transactions.isError) {
      return (
        <div role="alert" className="flex">
          <Button
            variant="link"
            size="sm"
            className={`h-auto self-start p-0 ${LINK_TOUCH}`}
            onClick={() => {
              void leftover.refetch()
              void transactions.refetch()
            }}
          >
            Não deu para carregar. Tentar de novo
          </Button>
        </div>
      )
    }
    if (leftover.isPending || transactions.isPending) return <LoadingBlock rows={4} />

    const data = leftover.data
    const todays = entriesOn(transactions.data, today)
    const totals = transactionTotals(todays)
    const negative = negativeText(data)
    const latest = latestEntries(todays)

    return (
      <>
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-muted-foreground">Saldo de hoje</p>
          {data.balance && data.today_cents !== null ? (
            <>
              <p className="text-2xl font-semibold">
                <Amount cents={data.today_cents} tone={data.today_cents < 0 ? 'negative' : undefined} />
              </p>
              <p className="text-xs text-muted-foreground">a partir do saldo de {formatDayMonth(data.balance.as_of)}</p>
            </>
          ) : (
            <Button variant="outline" size="sm" className={`mt-1 self-start ${TOUCH}`} onClick={onOpenBalance}>
              Informar saldo
            </Button>
          )}
          {negative && <p className="mt-1 text-sm font-medium text-warning">{negative}</p>}
        </div>
        <dl className="flex flex-col gap-1.5 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Hoje saíram</dt>
            <dd>
              <Amount cents={totals.expenseCents} tone="expense" spoken={false} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Hoje entraram</dt>
            <dd>
              <Amount cents={totals.incomeCents} tone="income" spoken={false} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Ainda saem até {formatDayMonth(data.horizon)}</dt>
            <dd>
              <Amount cents={data.outflow_cents} tone="expense" spoken={false} />
            </dd>
          </div>
        </dl>
        {latest.length > 0 && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <h3 id={latestHeading} className="text-sm font-semibold">
                Lançados hoje
              </h3>
              <Link to="/lancamentos" className={LINK}>
                Ver todos
              </Link>
            </div>
            <ul aria-labelledby={latestHeading} className="flex flex-col divide-y divide-(--today-card-divider)">
              {latest.map((entry) => (
                <li key={entry.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{entry.description}</span>
                  <Amount cents={entry.amount_cents} tone={entryTone(entry)} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    )
  }

  return (
    <section
      aria-labelledby={heading}
      className="today-card flex flex-col gap-4 rounded-2xl border bg-card p-4 text-card-foreground shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={heading} className="text-base font-semibold">
          Dinheiro
        </h2>
        <Link to="/financas" className={LINK}>
          Finanças <span aria-hidden="true">→</span>
        </Link>
      </div>
      {body()}
    </section>
  )
}
