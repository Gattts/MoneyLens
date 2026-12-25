import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Goal } from '@/lib/types'

import { expectNoMaskSpoken } from '@/test/spoken-text'

import { GoalsPage } from './GoalsPage'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, goals: { ...original.api.goals, list: vi.fn() } } }
})

function goal(overrides: Partial<Goal>): Goal {
  return {
    id: 1,
    name: 'Viagem',
    icon: '✈️',
    target_cents: 100_000,
    target_date: null,
    archived: false,
    saved_cents: 20_000,
    remaining_cents: 80_000,
    progress_pct: 20,
    months_left: null,
    monthly_needed_cents: null,
    ...overrides,
  }
}

function renderPage(path = '/metas') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <GoalsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

describe('GoalsPage', () => {
  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      vi.mocked(api.goals.list).mockResolvedValue([
        goal({ id: 1, name: 'Viagem', target_date: '2027-12-31', months_left: 12, monthly_needed_cents: 6_000 }),
      ])
      renderPage()
      await screen.findByText(/Viagem/)
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
  })

  it('a meta atrasada ganha o selo "atrasada" e a barra âmbar; a em dia, a barra da marca', async () => {
    vi.mocked(api.goals.list).mockResolvedValue([
      goal({ id: 1, name: 'Viagem', target_date: '2020-01-31', months_left: 0, monthly_needed_cents: 80_000 }),
      goal({ id: 2, name: 'Reserva' }),
    ])
    renderPage()
    const late = (await screen.findByText(/Viagem/)).closest<HTMLElement>('[data-slot="card"]')!
    const onTime = screen.getByText(/Reserva/).closest<HTMLElement>('[data-slot="card"]')!
    expect(within(late).getByText('atrasada')).toHaveClass('text-warning')
    expect(within(late).getByRole('progressbar').firstElementChild).toHaveClass('bg-warning-fill')
    expect(within(onTime).queryByText('atrasada')).not.toBeInTheDocument()
    expect(within(onTime).getByRole('progressbar').firstElementChild).toHaveClass('bg-brand')
  })

  it('chegando pelo atalho da lente (?nova=1), a janela Nova meta já abre', async () => {
    renderPage('/metas?nova=1')
    expect(await screen.findByRole('dialog', { name: 'Nova meta' })).toBeInTheDocument()
  })

  it('a frase soma o guardado nas metas, na cor de destaque; os chips contam as metas e as atrasadas', async () => {
    vi.mocked(api.goals.list).mockResolvedValue([
      goal({ id: 1, name: 'Viagem', saved_cents: 20_000, target_date: '2020-01-31' }),
      goal({ id: 2, name: 'Reserva', saved_cents: 23_000 }),
      goal({ id: 3, name: 'Carro', saved_cents: 90_000, archived: true }),
    ])
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Metas' })).toBeInTheDocument()
    const sentence = await screen.findByText(/^Você já guardou/)
    expect(sentence).toHaveTextContent('Você já guardou R$ 430,00 nas metas.')
    expect(sentence.querySelector('.text-primary')).not.toBeNull()
    expect(screen.getByText('2 metas')).toHaveAttribute('data-slot', 'chip')
    expect(screen.getByText('2 metas')).not.toHaveClass('text-warning')
    expect(screen.getByText('1 atrasada')).toHaveClass('text-warning')
    expect(screen.queryByText('Objetivos de poupança e quanto falta para chegar lá.')).not.toBeInTheDocument()
  })

  it('uma meta só, em dia: o chip diz "1 meta" e não há chip de atrasada', async () => {
    vi.mocked(api.goals.list).mockResolvedValue([goal({ id: 2, name: 'Reserva' })])
    renderPage()
    expect(await screen.findByText('1 meta')).toHaveAttribute('data-slot', 'chip')
    expect(screen.queryByText(/atrasada/)).not.toBeInTheDocument()
  })

  it('sem meta aberta (só arquivadas), o título fica simples, com a descrição', async () => {
    vi.mocked(api.goals.list).mockResolvedValue([goal({ id: 3, name: 'Carro', archived: true })])
    renderPage()
    expect(await screen.findByText('Objetivos de poupança e quanto falta para chegar lá.')).toBeInTheDocument()
    expect(screen.queryByText(/^Você já guardou/)).not.toBeInTheDocument()
  })
})
