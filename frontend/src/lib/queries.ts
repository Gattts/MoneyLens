import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { api, ApiError } from './api'
import type { Card, Invoice, Me, TransactionFilters } from './types'

/** Qual fatura: a que fecha em `month`, a que vence em `paidIn` ou, sem nenhum, a aberta. */
export interface InvoiceWhich {
  month?: string
  paidIn?: string
}

export const keys = {
  me: ['me'] as const,
  categories: ['categories'] as const,
  cards: ['cards'] as const,
  invoice: (cardId: number, which: InvoiceWhich) =>
    ['cards', cardId, 'invoice', which.paidIn ? `vence-${which.paidIn}` : (which.month ?? 'atual')] as const,
  invoiceMonth: (cardId: number, day: string) => ['cards', cardId, 'invoice-month', day] as const,
  goals: ['goals'] as const,
  transactions: (filters: TransactionFilters) => ['transactions', filters] as const,
  recurring: ['recurring'] as const,
  budget: ['budget'] as const,
  monthSummary: (month: string) => ['summary', 'month', month] as const,
  invoiceImports: ['invoice-imports'] as const,
  invoiceImport: (id: number) => ['invoice-imports', id] as const,
  rules: ['category-rules'] as const,
  users: ['admin-users'] as const,
  yearSummary: (year: number) => ['summary', 'year', year] as const,
  forecast: ['forecast', 'month'] as const,
  forecastModels: ['forecast', 'models'] as const,
  limits: ['limits'] as const,
  limitSuggestion: (categoryId: number | null) => ['limits', 'suggestion', categoryId] as const,
  alerts: ['alerts'] as const,
  notices: ['notices'] as const,
  leftover: ['leftover'] as const,
}

export const useMe = () =>
  useQuery<Me | null>({ queryKey: keys.me, queryFn: api.auth.me, retry: false, staleTime: Infinity })
// `enabled = false` adia a busca até o dado ser necessário (ex.: um diálogo ainda fechado).
export const useCategories = (enabled = true) =>
  useQuery({ queryKey: keys.categories, queryFn: api.categories.list, enabled })
export const useCards = (enabled = true) => useQuery({ queryKey: keys.cards, queryFn: api.cards.list, enabled })
export const useGoals = (enabled = true) => useQuery({ queryKey: keys.goals, queryFn: api.goals.list, enabled })
export const useRecurring = () => useQuery({ queryKey: keys.recurring, queryFn: api.recurring.list })
export const useBudgetSettings = () => useQuery({ queryKey: keys.budget, queryFn: api.budget.get })
export const useInvoiceImports = () => useQuery({ queryKey: keys.invoiceImports, queryFn: api.invoices.list })
export const useInvoiceImport = (id: number) =>
  useQuery({ queryKey: keys.invoiceImport(id), queryFn: () => api.invoices.get(id) })
export const useRules = () => useQuery({ queryKey: keys.rules, queryFn: api.rules.list })
export const useUsers = () => useQuery({ queryKey: keys.users, queryFn: api.admin.users.list })
export const useForecast = (enabled = true) =>
  useQuery({ queryKey: keys.forecast, queryFn: api.forecast.month, enabled })
/**
 * Tetos de um mês de pagamento (padrão: o atual). Trocando de mês, os do mês anterior ficam até os novos chegarem: no
 * Planejamento, a seção não encolhe para o carregando, e a Previsão e o Anual, embaixo, não pulam.
 */
export const useLimits = (month?: string) =>
  useQuery({
    queryKey: [...keys.limits, month ?? 'atual'],
    queryFn: () => api.limits.list(month),
    placeholderData: keepPreviousData,
  })
// Sem categoria escolhida não há o que sugerir.
export const useLimitSuggestion = (categoryId: number | null) =>
  useQuery({
    queryKey: keys.limitSuggestion(categoryId),
    queryFn: () => api.limits.suggestion(categoryId as number),
    enabled: categoryId !== null,
  })
export const useAlerts = () => useQuery({ queryKey: keys.alerts, queryFn: api.alerts.list })
export const useNotices = () => useQuery({ queryKey: keys.notices, queryFn: api.notices.list })
export const useLeftover = (enabled = true) => useQuery({ queryKey: keys.leftover, queryFn: api.leftover.get, enabled })
export const useForecastModels = () => useQuery({ queryKey: keys.forecastModels, queryFn: api.forecast.models })

export const useInvoice = (cardId: number, which: InvoiceWhich) =>
  useQuery({
    queryKey: keys.invoice(cardId, which),
    queryFn: () => api.cards.invoice(cardId, which),
    placeholderData: keepPreviousData,
  })

/** A fatura em que cai uma compra do dia; sem cartão, nada a perguntar. */
export const useInvoiceMonth = (cardId: number | undefined, day: string) =>
  useQuery({
    queryKey: keys.invoiceMonth(cardId ?? 0, day),
    queryFn: () => api.cards.invoiceMonth(cardId!, day),
    enabled: cardId !== undefined,
  })

const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404

/**
 * A fatura que vence no mês de cada cartão não arquivado, com a MESMA chave e a MESMA função de `useInvoice(card.id,
 * { paidIn: month })`: o cache é o do card Cartões do Resumo. O 404 quer dizer "nenhuma vence" e fica de fora; outro
 * erro vira `isError`, e o `refetch` busca só o que falhou.
 */
export function useMonthInvoices(
  month: string,
  cards: Card[] | undefined,
): {
  data: { card: Card; invoice: Invoice }[] | undefined
  isPending: boolean
  isError: boolean
  error: unknown
  refetch: () => void
} {
  const active = (cards ?? []).filter((card) => !card.archived)
  const results = useQueries({
    queries: active.map((card) => ({
      queryKey: keys.invoice(card.id, { paidIn: month }),
      queryFn: () => api.cards.invoice(card.id, { paidIn: month }),
    })),
  })
  const failed = results.filter((result) => result.isError && !isNotFound(result.error))
  const waiting = results.some((result) => result.isPending)
  const isPending = cards === undefined || waiting
  return {
    data: isPending
      ? undefined
      : results.flatMap((result, index) => (result.data ? [{ card: active[index], invoice: result.data }] : [])),
    isPending,
    isError: failed.length > 0,
    error: failed[0]?.error,
    refetch: () => failed.forEach((result) => void result.refetch()),
  }
}

export const useTransactions = (filters: TransactionFilters) =>
  useQuery({
    queryKey: keys.transactions(filters),
    queryFn: () => api.transactions.list(filters),
    placeholderData: keepPreviousData,
  })

export const useMonthSummary = (month: string, enabled = true) =>
  useQuery({
    queryKey: keys.monthSummary(month),
    queryFn: () => api.summary.month(month),
    placeholderData: keepPreviousData,
    enabled,
  })

export const useYearSummary = (year: number) =>
  useQuery({
    queryKey: keys.yearSummary(year),
    queryFn: () => api.summary.year(year),
    placeholderData: keepPreviousData,
  })

/**
 * Depois de salvar qualquer coisa, recarrega tudo que é calculado (totais, faturas, metas...).
 * O app é pequeno: recarregar tudo é barato e evita tela com número desatualizado.
 */
export function useRefreshData() {
  const queryClient = useQueryClient()
  return useCallback(
    () => queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== keys.me[0] }),
    [queryClient],
  )
}
