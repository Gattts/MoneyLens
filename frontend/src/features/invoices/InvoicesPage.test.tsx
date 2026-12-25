import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Card } from '@/lib/types'
import { expectNoMaskSpoken } from '@/test/spoken-text'

import { InvoicesPage } from './InvoicesPage'
import { detail, statement } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      cards: { ...original.api.cards, list: vi.fn() },
      invoices: { ...original.api.invoices, list: vi.fn() },
      rules: { ...original.api.rules, list: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
    },
  }
})

describe('InvoicesPage', () => {
  it('com o olho fechado, o total de cada importação não é lido como bolinhas', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([{ id: 3, name: 'Inter' } as Card])
    vi.mocked(api.invoices.list).mockResolvedValue({
      imports: [detail({ line_count: 2 }), statement({ id: 6, line_count: 3, total_cents: 1_250 })],
      standby_count: 0,
      standby_cents: 0,
    })
    vi.mocked(api.rules.list).mockResolvedValue([])
    vi.mocked(api.categories.list).mockResolvedValue([])
    setValuesHidden(true)
    try {
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <InvoicesPage />
          </MemoryRouter>
        </QueryClientProvider>,
      )
      await screen.findByText(/3 linhas/)
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
  })

  it('a fatura com mais crédito que compras aparece como crédito, sem "-R$"', async () => {
    vi.mocked(api.cards.list).mockResolvedValue([{ id: 3, name: 'Inter' } as Card])
    vi.mocked(api.invoices.list).mockResolvedValue({
      imports: [detail({ line_count: 2, total_cents: -4_000 })],
      standby_count: 0,
      standby_cents: 0,
    })
    vi.mocked(api.rules.list).mockResolvedValue([])
    vi.mocked(api.categories.list).mockResolvedValue([])
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <InvoicesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText(/2 linhas/)
    const text = (container.textContent ?? '').replace(/\u00a0/g, ' ')
    expect(text).toContain('crédito de R$ 40,00')
    expect(text).not.toMatch(/-\s?R\$/)
  })
})
