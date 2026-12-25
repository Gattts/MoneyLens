import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { LensFan } from './LensFan'

function Where() {
  const { pathname, search } = useLocation()
  return <output aria-label="Endereço">{pathname + search}</output>
}

function renderFan(path = '/lancamentos?mes=2026-10') {
  const onNewTransaction = vi.fn()
  render(
    <MemoryRouter initialEntries={[path]}>
      <button type="button">Fora</button>
      <LensFan onNewTransaction={onNewTransaction} />
      <Where />
    </MemoryRouter>,
  )
  return { onNewTransaction, lens: screen.getByRole('button', { name: 'Criar' }) }
}

describe('LensFan', () => {
  it('a lente abre os 4 atalhos', async () => {
    const { lens } = renderFan()
    expect(lens).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    await userEvent.click(lens)
    expect(lens).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('menu', { name: 'Criar' })
    expect(lens).toHaveAttribute('aria-controls', menu.id)
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Lançamento',
      'Fixa',
      'Fatura',
      'Meta',
    ])
  })

  it('abrir foca o primeiro atalho, e as setas andam entre eles', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    expect(screen.getByRole('menuitem', { name: 'Lançamento' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('menuitem', { name: 'Fixa' })).toHaveFocus()
    await userEvent.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'Meta' })).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Lançamento' })).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getByRole('menuitem', { name: 'Meta' })).toHaveFocus()
  })

  it('Esc fecha e devolve o foco à lente', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
    expect(lens).toHaveAttribute('aria-expanded', 'false')
    expect(lens).toHaveFocus()
  })

  it('clicar fora fecha', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    await userEvent.click(screen.getByRole('button', { name: 'Fora' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(lens).toHaveAttribute('aria-expanded', 'false')
  })

  it('tocar de novo na lente fecha', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    await userEvent.click(lens)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('segurar a lente (menu de contexto do celular) também abre o leque', async () => {
    const { lens } = renderFan()
    await userEvent.pointer({ keys: '[MouseRight]', target: lens })
    expect(screen.getByRole('menu', { name: 'Criar' })).toBeInTheDocument()
  })

  it('Meta leva a Metas já abrindo a janela', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Meta' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('/metas?nova=1')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('Fixa leva a Fixas já abrindo a janela, e Fatura leva a Importar', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fixa' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('/fixas?nova=1')
    await userEvent.click(lens)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fatura' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent(/^\/faturas$/)
  })

  it('no Safari e no iPhone, o clique num atalho tira o foco sem destino, e o leque não fecha antes do clique', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    // O WebKit não foca o botão clicado: no mousedown, o atalho focado perde o foco para lugar nenhum.
    fireEvent.focusOut(screen.getByRole('menuitem', { name: 'Lançamento' }), { relatedTarget: null })
    expect(lens).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Meta' }))
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('/metas')
  })

  it('o Tab que sai do leque fecha, sem puxar o foco de volta', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    const outside = screen.getByRole('button', { name: 'Fora' })
    fireEvent.focusOut(screen.getByRole('menuitem', { name: 'Lançamento' }), { relatedTarget: outside })
    expect(lens).toHaveAttribute('aria-expanded', 'false')
  })

  it('os atalhos têm fundo opaco: na Lente, o cartão é translúcido e o texto de baixo apareceria', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    for (const item of screen.getAllByRole('menuitem')) {
      const [circle, label] = [...item.children]
      expect(circle).toHaveClass('bg-popover')
      expect(label).toHaveClass('bg-popover')
    }
  })

  it('Lançamento abre a janela ali mesmo', async () => {
    const { lens, onNewTransaction } = renderFan()
    await userEvent.click(lens)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Lançamento' }))
    expect(onNewTransaction).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('/lancamentos?mes=2026-10')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
