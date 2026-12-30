import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, useState } from 'react'
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
      'Importar',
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
    await userEvent.click(screen.getByRole('menuitem', { name: 'Importar' }))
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
    expect(screen.getByRole('menuitem', { name: 'Importar' })).toHaveFocus()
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
    expect(labels()).toEqual(['Lançamento', 'Fixa', 'Importar', 'Meta', 'Pagar fatura'])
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
    expect(labels()).toEqual(['Lançamento', 'Fixa', 'Importar', 'Meta'])
  })

  it('no celular, ficam 4 mesmo com Pagar fatura', async () => {
    await userEvent.setup().click(renderPayFan(vi.fn()))
    expect(labels()).toEqual(['Lançamento', 'Fixa', 'Importar', 'Meta'])
  })
})

function drawerCalls() {
  return {
    onOpen: vi.fn<(options: { listen: boolean }) => void>(),
    onClose: vi.fn<() => void>(),
    onRelease: vi.fn<() => void>(),
    onNewTransaction: vi.fn<() => void>(),
  }
}
type DrawerCalls = ReturnType<typeof drawerCalls>

/** A lente com a gaveta de verdade em volta: abrir e fechar mudam o `open` que ela recebe, como no Shell. */
function DrawerFan({ voice, calls }: { voice: boolean; calls: DrawerCalls }) {
  const [open, setOpen] = useState(false)
  return (
    <LensFan
      onNewTransaction={calls.onNewTransaction}
      drawer={{
        open,
        voice,
        onOpen: (options) => {
          calls.onOpen(options)
          setOpen(true)
        },
        onClose: () => {
          calls.onClose()
          setOpen(false)
        },
        onRelease: calls.onRelease,
      }}
    />
  )
}

function renderDrawerFan({ voice = true } = {}) {
  const calls = drawerCalls()
  render(
    <MemoryRouter initialEntries={['/lancamentos']}>
      <button type="button">Fora</button>
      <DrawerFan voice={voice} calls={calls} />
      <Where />
    </MemoryRouter>,
  )
  return { ...calls, lens: screen.getByRole('button', { name: 'Criar' }) }
}

/** Um toque de dedo: o pointerdown, o pointerup e o clique que vem deles (o clique de um ponteiro tem `detail` 1). */
function tap(lens: HTMLElement) {
  fireEvent.pointerDown(lens)
  fireEvent.pointerUp(lens)
  fireEvent.click(lens, { detail: 1 })
}

/** Põe o dedo na lente e espera o tempo dado, sem soltar. */
function press(lens: HTMLElement, ms: number) {
  fireEvent.pointerDown(lens)
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

const rotated = (lens: HTMLElement) => lens.querySelector('svg')?.classList.contains('rotate-45')

describe('LensFan: a gaveta do celular', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('o toque abre o leque e a gaveta', () => {
    const { lens, onOpen } = renderDrawerFan()
    tap(lens)
    expect(screen.getAllByRole('menuitem')).toHaveLength(4)
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ listen: false })
    expect(lens).toHaveAttribute('aria-expanded', 'true')
  })

  it('com a gaveta aberta, a lente mostra o X, e o toque fecha o leque e a gaveta', () => {
    const { lens, onClose, onOpen } = renderDrawerFan()
    tap(lens)
    expect(rotated(lens)).toBe(true)
    tap(lens)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(lens).toHaveAttribute('aria-expanded', 'false')
    expect(rotated(lens)).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('segurar 450 ms abre a gaveta ouvindo, sem o leque; soltar avisa, e o clique depois é ignorado', () => {
    const { lens, onOpen, onRelease, onClose } = renderDrawerFan()
    press(lens, 449)
    expect(onOpen).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ listen: true })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    // Só a gaveta está aberta: a lente já é o X.
    expect(lens).toHaveAttribute('aria-expanded', 'true')
    expect(rotated(lens)).toBe(true)
    // O Android manda o menu de contexto ao segurar: nem o leque nem o menu do navegador abrem.
    expect(fireEvent.contextMenu(lens)).toBe(false)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.pointerUp(lens)
    expect(onRelease).toHaveBeenCalledTimes(1)
    fireEvent.click(lens, { detail: 1 })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(lens).toHaveAttribute('aria-expanded', 'true')
  })

  it('menos de 450 ms é um toque', () => {
    const { lens, onOpen } = renderDrawerFan()
    press(lens, 300)
    fireEvent.pointerUp(lens)
    fireEvent.click(lens, { detail: 1 })
    expect(screen.getAllByRole('menuitem')).toHaveLength(4)
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ listen: false })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('com voz, o menu de contexto antes dos 450 ms também não abre o leque, e o segurar continua', () => {
    const { lens, onOpen } = renderDrawerFan()
    press(lens, 200)
    expect(fireEvent.contextMenu(lens)).toBe(false)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ listen: true })
  })

  it('soltar fora da lente, ou o navegador cancelar o toque, também conta como soltar, uma vez só', () => {
    const { lens, onRelease } = renderDrawerFan()
    press(lens, 450)
    fireEvent.pointerCancel(lens)
    fireEvent.pointerLeave(lens)
    expect(onRelease).toHaveBeenCalledTimes(1)
  })

  it('depois de segurar e soltar fora, o Enter na lente não é ignorado (só o clique do dedo é)', () => {
    const { lens, onClose } = renderDrawerFan()
    press(lens, 450)
    fireEvent.pointerLeave(lens)
    // O Enter e o espaço chegam como um clique com `detail` 0.
    fireEvent.click(lens)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('com a gaveta aberta, segurar a lente é um toque: não ouve de novo', () => {
    const { lens, onOpen } = renderDrawerFan()
    tap(lens)
    press(lens, 1000)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('sem voz no navegador, segurar é um toque: o menu de contexto abre o leque e a gaveta, como antes', () => {
    const { lens, onOpen } = renderDrawerFan({ voice: false })
    press(lens, 1000)
    expect(onOpen).not.toHaveBeenCalled()
    expect(fireEvent.contextMenu(lens)).toBe(false)
    expect(screen.getAllByRole('menuitem')).toHaveLength(4)
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ listen: false })
  })

  it('o Esc com o leque e a gaveta abertos fecha os dois, e o foco vai para a lente', () => {
    const { lens, onClose } = renderDrawerFan()
    tap(lens)
    const first = screen.getByRole('menuitem', { name: 'Lançamento' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(lens).toHaveFocus()
    expect(lens).toHaveAttribute('aria-expanded', 'false')
  })

  it('escolher um atalho fecha a gaveta, tanto o que abre a janela quanto o que muda de página', () => {
    const { lens, onClose, onNewTransaction } = renderDrawerFan()
    tap(lens)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Lançamento' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onNewTransaction).toHaveBeenCalledTimes(1)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    tap(lens)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Meta' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status', { name: 'Endereço' })).toHaveTextContent('/metas?nova=1')
  })

  it('no computador, o toque só abre o leque, e segurar não ouve: a gaveta é do celular', () => {
    desktop()
    const { lens, onOpen } = renderDrawerFan()
    press(lens, 1000)
    fireEvent.pointerUp(lens)
    fireEvent.click(lens, { detail: 1 })
    expect(screen.getAllByRole('menuitem')).toHaveLength(4)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('a lente usa a ref que vem de fora (o Shell põe o foco nela depois de salvar)', () => {
    const lensRef = createRef<HTMLButtonElement>()
    render(
      <MemoryRouter>
        <LensFan onNewTransaction={vi.fn()} lensRef={lensRef} />
      </MemoryRouter>,
    )
    expect(lensRef.current).toBe(screen.getByRole('button', { name: 'Criar' }))
  })
})
