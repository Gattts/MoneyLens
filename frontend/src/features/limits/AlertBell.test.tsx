import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { keys } from '@/lib/queries'

import { AlertBell } from './AlertBell'
import { AlertsProvider } from './AlertsPanel'
import { alert, alerts, notices } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      alerts: { list: vi.fn(), read: vi.fn() },
      notices: { list: vi.fn(), read: vi.fn(), close: vi.fn() },
      limits: { ...original.api.limits, list: vi.fn() },
    },
  }
})

beforeEach(() => {
  vi.mocked(api.alerts.list)
    .mockReset()
    .mockResolvedValue(alerts([alert({ id: 1 })]))
  vi.mocked(api.notices.list).mockReset().mockResolvedValue(notices([]))
  vi.mocked(api.limits.list).mockReset().mockResolvedValue([])
})

function renderBell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AlertsProvider>
          <AlertBell />
        </AlertsProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}

describe('AlertBell', () => {
  it('balança quando chega aviso novo, não quando a tela abre nem quando os avisos são lidos', async () => {
    const client = renderBell()
    const bell = screen.getByRole('button', { name: 'Avisos' })
    await within(bell).findByText('1')
    const icon = bell.querySelector('svg')!
    expect(icon).not.toHaveClass('motion-wiggle')

    act(() => client.setQueryData(keys.alerts, alerts([alert({ id: 1 }), alert({ id: 2 })])))
    await within(bell).findByText('2')
    expect(icon).toHaveClass('motion-wiggle')
    fireEvent.animationEnd(icon)
    expect(icon).not.toHaveClass('motion-wiggle')

    act(() => client.setQueryData(keys.alerts, alerts([])))
    await vi.waitFor(() => expect(within(bell).queryByText(/\d/)).not.toBeInTheDocument())
    expect(icon).not.toHaveClass('motion-wiggle')
  })
})
