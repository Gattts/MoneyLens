import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Category, SpendingLimit } from '@/lib/types'

import { LimitForm } from './LimitForm'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, limits: { ...original.api.limits, suggestion: vi.fn() } } }
})

const CATEGORY = { id: 1, name: 'Mercado', icon: '🛒', kind: 'expense' } as Category
const LIMIT: SpendingLimit = {
  id: 9,
  category_id: 1,
  name: 'Mercado',
  icon: '🛒',
  amount_cents: 50_000,
  income_percent: 10,
  income_cents: 500_000,
  no_income: false,
  spent_cents: 0,
  percent: 0,
  p50_cents: null,
  will_exceed: false,
  active: true,
}

afterEach(() => setValuesHidden(false))

describe('LimitForm', () => {
  it('formulário de teto mostra o valor real mesmo com os valores escondidos', async () => {
    setValuesHidden(true)
    vi.mocked(api.limits.suggestion).mockResolvedValue({
      income_cents: 500_000,
      suggested_cents: 40_000,
      suggested_percent: 8,
      low_cents: 30_000,
      high_cents: 45_000,
      months: 3,
    })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LimitForm initial={LIMIT} categories={[CATEGORY]} onSubmit={vi.fn()} onCancel={vi.fn()} />
      </QueryClientProvider>,
    )
    const help = await screen.findByText(/da renda prevista =/)
    expect(help.textContent?.replace(/\s/g, ' ')).toBe('10% da renda prevista = R$ 500,00 neste mês')
    expect(screen.getByText(/^Sugestão/).textContent?.replace(/\s/g, ' ')).toContain('(R$ 400,00)')
    expect(document.body.textContent).not.toContain('•••')
  })
})
