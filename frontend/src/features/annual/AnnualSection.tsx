import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'

import { Amount, StatCard } from '@/components/money-display'
import { Chip, PageHeader, SectionCard, SentenceSkeleton } from '@/components/page'
import { LoadingBlock, QueryError } from '@/components/query-state'
import { Button } from '@/components/ui/button'
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useYearParam } from '@/hooks/usePeriodParams'
import { currentMonth, formatMonthLabel, formatMonthShort } from '@/lib/dates'
import { THERMOMETER_LABELS } from '@/lib/labels'
import { directionOf, formatAxisValue } from '@/lib/money'
import { useYearSummary } from '@/lib/queries'
import type { PeriodTotals, YearMonth } from '@/lib/types'
import { cn } from '@/lib/utils'

const chartConfig = {
  income: { label: 'Receitas', color: 'var(--income)' },
  spending: { label: 'Gastos', color: 'var(--expense)' },
  savings: { label: 'Poupança', color: 'var(--savings)' },
} satisfies ChartConfig

const hasPending = (period: PeriodTotals) =>
  [period.income, period.needs, period.wants, period.savings].some((flow) => flow.pending_cents > 0)

function MonthRow({ month }: { month: YearMonth }) {
  const pending = hasPending(month)
  const label = formatMonthLabel(month.month).split(' de ')[0]
  return (
    <TableRow className={cn(pending && 'text-muted-foreground')}>
      <TableCell className="capitalize">
        {label}
        {pending && <span title="Inclui fixas ainda não confirmadas"> *</span>}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <Amount cents={month.income.total_cents} />
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <Amount cents={month.needs.total_cents} />
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <Amount cents={month.wants.total_cents} />
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <Amount cents={month.savings.total_cents} />
      </TableCell>
      <TableCell className="text-right font-medium">
        <Amount cents={month.balance_cents} tone={directionOf(month.balance_cents)} />
      </TableCell>
    </TableRow>
  )
}

/** O ano mês a mês, uma seção do Planejamento (#anual), com o seletor de ano dela. */
export function AnnualSection() {
  const [year, setYear] = useYearParam()
  const summary = useYearSummary(year)
  // Ao trocar de ano, a consulta mostra o ano anterior até o novo chegar; a frase e os chips esperam o novo.
  const settled = summary.data && !summary.isPlaceholderData ? summary.data : null
  // Guardar não é gastar: as saídas somam necessidades e desejos, e a poupança vai à parte, nos investimentos.
  const spent = settled ? settled.needs.total_cents + settled.wants.total_cents : 0
  const invested = settled?.savings.total_cents ?? 0
  // Só o ano que já acabou fica no passado: o de agora e os próximos ainda têm fixas e meses por vir, e os chips
  // falam do ano inteiro com substantivos.
  const closed = settled !== null && settled.year < Number(currentMonth().slice(0, 4))
  const labels = closed
    ? { income: 'Entrou', spent: 'Saiu', invested: 'Investido' }
    : { income: 'Entradas', spent: 'Saídas', invested: 'Investimentos' }
  // Sem nada no ano, nem previsto, não há o que sobrar nem faltar.
  const empty = settled !== null && settled.income.total_cents === 0 && spent === 0 && invested === 0

  return (
    <section id="anual" aria-labelledby="anual-titulo" className="flex flex-col gap-6">
      <PageHeader
        title="Anual"
        level={2}
        headingId="anual-titulo"
        description="O ano mês a mês."
        sentence={
          summary.isError ? undefined : !settled ? (
            <SentenceSkeleton />
          ) : empty ? (
            `Nenhum lançamento em ${settled.year}.`
          ) : settled.balance_cents >= 0 ? (
            <>
              Em {settled.year}, {closed ? 'sobraram' : 'devem sobrar'}{' '}
              <Amount cents={settled.balance_cents} tone={directionOf(settled.balance_cents)} spoken={false} />.
            </>
          ) : (
            <>
              Em {settled.year}, {closed ? 'faltaram' : 'devem faltar'}{' '}
              <Amount cents={settled.balance_cents} tone="expense" spoken={false} />.
            </>
          )
        }
        chips={
          settled && (
            <>
              <Chip>
                {labels.income}{' '}
                <Amount
                  cents={settled.income.total_cents}
                  tone={settled.income.total_cents > 0 ? 'income' : undefined}
                  spoken={false}
                />
              </Chip>
              <Chip>
                {labels.spent} <Amount cents={spent} tone={spent > 0 ? 'expense' : undefined} spoken={false} />
              </Chip>
              {invested > 0 && (
                <Chip>
                  {labels.invested} <Amount cents={invested} tone="savings" />
                </Chip>
              )}
            </>
          )
        }
        actions={
          <div className="flex items-center gap-1" role="group" aria-label="Escolher ano">
            <Button
              variant="outline"
              size="icon"
              aria-label="Ano anterior"
              disabled={year <= 2000}
              onClick={() => setYear(year - 1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span className="min-w-16 text-center text-sm font-medium" aria-live="polite">
              {year}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label="Próximo ano"
              disabled={year >= 2100}
              onClick={() => setYear(year + 1)}
            >
              <ChevronRightIcon />
            </Button>
          </div>
        }
      />
      {summary.isError ? (
        <QueryError error={summary.error} onRetry={() => void summary.refetch()} />
      ) : summary.isPending ? (
        <LoadingBlock rows={8} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard title="Receitas no ano" cents={summary.data.income.total_cents} tone="income" />
            <StatCard
              title="Gastos no ano"
              cents={summary.data.needs.total_cents + summary.data.wants.total_cents}
              tone="expense"
              hint={`Termômetro do ano: ${THERMOMETER_LABELS[summary.data.thermometer.status]}`}
            />
            <StatCard title="Poupança no ano" cents={summary.data.savings.total_cents} tone="savings" />
            <StatCard title="Saldo do ano" cents={summary.data.balance_cents} tone="result" />
          </div>

          <SectionCard title="Receitas, gastos e poupança por mês">
            <ChartContainer config={chartConfig} className="h-72 w-full">
              <BarChart
                accessibilityLayer
                data={summary.data.months.map((month) => ({
                  label: formatMonthShort(month.month).split('/')[0],
                  income: month.income.total_cents / 100,
                  spending: (month.needs.total_cents + month.wants.total_cents) / 100,
                  savings: month.savings.total_cents / 100,
                }))}
              >
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis
                  width={56}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) => formatAxisValue(value)}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(value, name) => (
                        <div className="flex w-full justify-between gap-4">
                          <span className="text-muted-foreground">
                            {chartConfig[name as keyof typeof chartConfig]?.label ?? name}
                          </span>
                          <span className="font-medium tabular-nums">
                            <Amount cents={Math.round(Number(value) * 100)} />
                          </span>
                        </div>
                      )}
                    />
                  }
                />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="income" fill="var(--color-income)" radius={4} />
                <Bar dataKey="spending" fill="var(--color-spending)" radius={4} />
                <Bar dataKey="savings" fill="var(--color-savings)" radius={4} />
              </BarChart>
            </ChartContainer>
          </SectionCard>

          <SectionCard title="Mês a mês" description="Linhas com * ainda têm fixas a confirmar.">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mês</TableHead>
                  <TableHead className="text-right">Receitas</TableHead>
                  <TableHead className="text-right">Necessidades</TableHead>
                  <TableHead className="text-right">Desejos</TableHead>
                  <TableHead className="text-right">Poupança</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.data.months.map((month) => (
                  <MonthRow key={month.month} month={month} />
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Amount cents={summary.data.income.total_cents} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Amount cents={summary.data.needs.total_cents} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Amount cents={summary.data.wants.total_cents} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Amount cents={summary.data.savings.total_cents} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Amount cents={summary.data.balance_cents} tone={directionOf(summary.data.balance_cents)} />
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </SectionCard>
        </>
      )}
    </section>
  )
}
