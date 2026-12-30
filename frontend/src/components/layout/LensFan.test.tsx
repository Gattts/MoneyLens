import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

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

  it('o Tab no último atalho fecha o leque, mesmo quando o foco sai da página (sem destino)', async () => {
    render(
      <MemoryRouter>
        <LensFan onNewTransaction={vi.fn()} />
      </MemoryRouter>,
    )
    const lens = screen.getByRole('button', { name: 'Criar' })
    await userEvent.click(lens)
    await userEvent.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'Meta' })).toHaveFocus()
    await userEvent.tab()
    expect(lens).toHaveAttribute('aria-expanded', 'false')
  })

  it('o Shift+Tab no último atalho fica no leque', async () => {
    const { lens } = renderFan()
    await userEvent.click(lens)
    await userEvent.keyboard('{End}')
    await userEvent.tab({ shift: true })
    expect(screen.getByRole('menuitem', { name: 'Fatura' })).toHaveFocus()
    expect(lens).toHaveAttribute('aria-expanded', 'true')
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

function HistoryButtons() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => void navigate(-1)}>
        Voltar
      </button>
      <button type="button" onClick={() => void navigate(1)}>
        Avançar
      </button>
    </>
  )
}

function renderFanWithLink() {
  render(
    <MemoryRouter initialEntries={['/lancamentos']}>
      <Link to="/cartoes">Ir para Cartões</Link>
      <LensFan onNewTransaction={vi.fn()} />
    </MemoryRouter>,
  )
  return screen.getByRole('button', { name: 'Criar' })
}

describe('LensFan: fechar sem foco nem atalho', () => {
  it('voltar e avançar no navegador não reabre o leque na página em que ele abriu', async () => {
    render(
      <MemoryRouter initialEntries={['/', '/lancamentos']} initialIndex={1}>
        <HistoryButtons />
        <LensFan onNewTransaction={vi.fn()} />
      </MemoryRouter>,
    )
    const lens = screen.getByRole('button', { name: 'Criar' })
    await userEvent.click(lens)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    // O botão do navegador não toca a página: o fireEvent não dispara o pointerdown que fecharia o leque.
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Avançar' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(lens).toHaveAttribute('aria-expanded', 'false')
  })

  it('fechando, os atalhos ficam inert (sem Tab e sem clique) até voltarem para dentro da lente', async () => {
    const lens = renderFanWithLink()
    await userEvent.click(lens)
    await userEvent.keyboard('{Escape}')
    const items = document.querySelectorAll('.fan-item')
    expect(items).toHaveLength(4) // ainda voltando
    for (const item of items) expect(item.closest('[inert]')).not.toBeNull()
  })

  it('clicar no fundo da página, fora de qualquer botão, fecha', async () => {
    const lens = renderFanWithLink()
    await userEvent.click(lens)
    await userEvent.click(document.body)
    expect(lens).toHaveAttribute('aria-expanded', 'false')
  })

  it('mudar de página fecha, mesmo sem toque fora (ex.: voltar no navegador)', async () => {
    const lens = renderFanWithLink()
    await userEvent.click(lens)
    fireEvent.click(screen.getByRole('link', { name: 'Ir para Cartões' }))
    expect(lens).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})

/** Uma tela de computador: só a pergunta da largura muda. */
function desktop() {
  const real = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) =>
    query === '(min-width: 48rem)' ? ({ ...real(query), matches: true } as MediaQueryList) : real(query),
  )
}

function renderPayFan(onPayInvoice?: () => void) {
  render(
    <MemoryRouter initialEntries={['/lancamentos']}>
      <LensFan onNewTransaction={vi.fn()} onPayInvoice={onPayInvoice} />
    </MemoryRouter>,
  )
  return screen.getByRole('button', { name: 'Criar' })
}

const labels = () => screen.getAllByRole('menuitem').map((item) => item.textContent)

describe('LensFan: Pagar fatura', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('no computador, o leque ganha o 5º atalho, e o toque nele fecha o leque e abre o Pagar fatura', async () => {
    desktop()
    const onPayInvoice = vi.fn()
    const lens = renderPayFan(onPayInvoice)
    const user = userEvent.setup()
    await user.click(lens)
    expect(labels()).toEqual(['Lançamento', 'Fixa', 'Fatura', 'Meta', 'Pagar fatura'])
    const pay = screen.getByRole('menuitem', { name: 'Pagar fatura' })
    expect(pay.style.getPropertyValue('--fan-x')).toMatch(/^-?\d/)
    await user.click(pay)
    expect(onPayInvoice).toHaveBeenCalledTimes(1)
    expect(lens).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('as setas e o Tab contam os 5 atalhos', async () => {
    desktop()
    const lens = renderPayFan(vi.fn())
    const user = userEvent.setup()
    await user.click(lens)
    await user.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'Pagar fatura' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Lançamento' })).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: 'Pagar fatura' })).toHaveFocus()
    await user.keyboard('{Tab}')
    expect(lens).toHaveAttribute('aria-expanded', 'false')
  })

  it('no computador, sem Pagar fatura (conta sem cartão), ficam 4', async () => {
    desktop()
    await userEvent.setup().click(renderPayFan())
    expect(labels()).toEqual(['Lançamento', 'Fixa', 'Fatura', 'Meta'])
  })

  it('no celular, ficam 4 mesmo com Pagar fatura', async () => {
    await userEvent.setup().click(renderPayFan(vi.fn()))
    expect(labels()).toEqual(['Lançamento', 'Fixa', 'Fatura', 'Meta'])
  })
})
