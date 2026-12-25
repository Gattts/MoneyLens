import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { setValuesHidden } from '@/lib/hidden-values'

import { spokenText } from '@/test/spoken-text'

import { Amount, MaskedText, ProgressBar, StatCard } from './money-display'

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s/g, ' ')
const statValue = (container: HTMLElement) => container.querySelector('[data-slot="card-title"]')
/** As classes de cor do dinheiro que o elemento tem (o `not.toHaveClass(a, b)` só falha com todas juntas). */
const moneyColors = (element: ChildNode | Element | null | undefined) =>
  [...((element as Element | null)?.classList ?? [])].filter((name) =>
    ['text-income', 'text-expense', 'text-primary', 'text-savings'].includes(name),
  )

describe('Amount', () => {
  it('a seta não se separa do valor numa quebra de linha', () => {
    render(<Amount cents={678_560} tone="income" />)
    expect(screen.getByText('↑').parentElement).toHaveClass('whitespace-nowrap')
  })

  it('entrada: verde, ↑, e o leitor de tela ouve "entrada"', () => {
    const { container } = render(<Amount cents={720000} tone="income" />)
    expect(text(container)).toBe('entrada, ↑ R$ 7.200,00')
    expect(container.firstChild).toHaveClass('text-income')
  })

  it('saída: vermelho, ↓, sem sinal mesmo com valor negativo', () => {
    const { container } = render(<Amount cents={-3200} tone="expense" />)
    expect(text(container)).toBe('saída, ↓ R$ 32,00')
    expect(container.firstChild).toHaveClass('text-expense')
  })

  it('saldo negativo: vermelho com ↓, e o leitor de tela ouve "negativo"', () => {
    const { container } = render(<Amount cents={-15000} tone="negative" />)
    expect(text(container)).toBe('negativo, ↓ R$ 150,00')
    expect(container.firstChild).toHaveClass('text-expense')
  })

  it('a seta não vai para o leitor de tela e o número fica num span próprio', () => {
    render(<Amount cents={5000} tone="income" />)
    expect(screen.getByText('↑')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('R$ 50,00').tagName).toBe('SPAN')
  })

  it.each(['income', 'expense', 'savings', 'accent'] as const)(
    'zero fica neutro mesmo com o tom %s: sem seta e sem cor',
    (tone) => {
      const { container } = render(<Amount cents={0} tone={tone} />)
      expect(text(container)).toBe('R$ 0,00')
      expect(moneyColors(container.firstChild)).toEqual([])
    },
  )

  it('destaque e poupança saem sem seta; sem tom, herda a cor', () => {
    const accent = render(<Amount cents={1000} tone="accent" />)
    expect(text(accent.container)).toBe('R$ 10,00')
    expect(accent.container.firstChild).toHaveClass('text-primary')
    const savings = render(<Amount cents={2000} tone="savings" />)
    expect(text(savings.container)).toBe('R$ 20,00')
    expect(savings.container.firstChild).toHaveClass('text-savings')
    const plain = render(<Amount cents={3000} />)
    expect(text(plain.container)).toBe('R$ 30,00')
    expect(moneyColors(plain.container.firstChild)).toEqual([])
  })
})

describe('StatCard', () => {
  it('resultado negativo sai em vermelho, com ↓ e sem "-"', () => {
    const { container } = render(<StatCard title="Resultado do mês" cents={-15000} tone="result" />)
    expect(text(statValue(container))).toBe('saída, ↓ R$ 150,00')
    expect(statValue(container)?.firstElementChild).toHaveClass('text-expense')
  })

  it('resultado positivo sai em verde com ↑', () => {
    const { container } = render(<StatCard title="Resultado do mês" cents={15000} tone="result" />)
    expect(text(statValue(container))).toBe('entrada, ↑ R$ 150,00')
    expect(statValue(container)?.firstElementChild).toHaveClass('text-income')
  })

  it('resultado zero fica sem seta e sem cor', () => {
    const { container } = render(<StatCard title="Resultado do mês" cents={0} tone="result" />)
    expect(text(statValue(container))).toBe('R$ 0,00')
  })

  it('Receitas com ↑ verde e Gastos com ↓ vermelho', () => {
    const income = render(<StatCard title="Receitas" cents={500000} tone="income" />)
    expect(text(statValue(income.container))).toBe('entrada, ↑ R$ 5.000,00')
    const expense = render(<StatCard title="Gastos" cents={320000} tone="expense" />)
    expect(text(statValue(expense.container))).toBe('saída, ↓ R$ 3.200,00')
    expect(statValue(expense.container)?.firstElementChild).toHaveClass('text-expense')
  })

  it('Receitas de um mês vazio saem neutras, sem ↑ e sem verde', () => {
    const { container } = render(<StatCard title="Receitas" cents={0} tone="income" />)
    expect(text(statValue(container))).toBe('R$ 0,00')
    expect(moneyColors(statValue(container)?.firstElementChild)).toEqual([])
  })

  it('Poupança fica em petróleo, sem seta', () => {
    const { container } = render(<StatCard title="Poupança" cents={80000} tone="savings" />)
    expect(text(statValue(container))).toBe('R$ 800,00')
    expect(statValue(container)?.firstElementChild).toHaveClass('text-savings')
  })

  it('"Vai faltar" (danger) sai como saída', () => {
    const { container } = render(<StatCard title="Vai faltar até 24/12" cents={15000} tone="danger" />)
    expect(text(statValue(container))).toBe('saída, ↓ R$ 150,00')
  })
})

describe('ProgressBar', () => {
  it('o preenchimento cresce do zero na chegada (motion-grow)', () => {
    render(<ProgressBar label="Mercado" value={50} max={100} tone="needs" />)
    expect(screen.getByRole('progressbar').firstElementChild).toHaveClass('motion-grow')
  })

  const fill = (container: HTMLElement) => container.querySelector('[role="progressbar"] > div')

  it.each([
    ['brand', 'bg-brand'],
    ['warning', 'bg-warning-fill'],
  ] as const)('o tom %s pinta a barra com %s', (tone, className) => {
    const { container } = render(<ProgressBar label="Progresso" value={50} max={100} tone={tone} />)
    expect(fill(container)).toHaveClass(className)
  })

  it('passar do máximo, quando é ruim, pinta de vermelho do dinheiro', () => {
    const { container } = render(<ProgressBar label="Desejos" value={150} max={100} tone="wants" />)
    expect(fill(container)).toHaveClass('bg-expense')
    expect(screen.getByText('150%')).toHaveClass('text-expense')
  })
})

describe('com os valores escondidos', () => {
  afterEach(() => setValuesHidden(false))

  it('Amount escondido: a seta e a cor ficam, e o leitor de tela ouve "entrada, valor oculto"', () => {
    setValuesHidden(true)
    const { container } = render(<Amount cents={720000} tone="income" />)
    expect(container.firstChild).toHaveClass('text-income')
    expect(screen.getByText('↑')).toBeInTheDocument()
    expect(screen.getByText('R$ •••••')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('valor oculto')).toHaveClass('sr-only')
    expect(container.textContent).not.toMatch(/7\.200/)
  })

  it('StatCard escondido também mascara', () => {
    setValuesHidden(true)
    const { container } = render(<StatCard title="Gastos" cents={320000} tone="expense" />)
    expect(text(statValue(container))).toBe('saída, ↓ R$ •••••valor oculto')
  })

  it('Amount visible mostra o valor real mesmo escondido (formulários)', () => {
    setValuesHidden(true)
    render(<Amount cents={5000} tone="income" visible />)
    expect(screen.getByText('R$ 50,00')).toBeInTheDocument()
  })
})

describe('olho fechado no leitor de tela', () => {
  afterEach(() => setValuesHidden(false))

  it('MaskedText lê a máscara dentro do texto como "valor oculto"', () => {
    setValuesHidden(true)
    const { container } = render(<MaskedText text="disponível R$ •••••" />)
    expect(spokenText(container)).toBe('disponível valor oculto')
    expect(text(container)).toContain('R$ •••••')
  })

  it('MaskedText sem máscara devolve o texto como está', () => {
    const { container } = render(<MaskedText text="disponível R$ 10,00" />)
    expect(spokenText(container)).toBe('disponível R$ 10,00')
  })

  it('Amount com spoken={false} não diz "saída"; o padrão diz', () => {
    const quiet = render(<Amount cents={-100} tone="expense" spoken={false} />)
    expect(text(quiet.container)).toBe('↓ R$ 1,00')
    expect(quiet.container.textContent).not.toContain('saída')
    quiet.unmount()
    const { container } = render(<Amount cents={-100} tone="expense" />)
    expect(text(container)).toBe('saída, ↓ R$ 1,00')
  })

  it('o detalhe da barra e a dica do card, em texto, leem a máscara como "valor oculto"', () => {
    setValuesHidden(true)
    const { container } = render(
      <>
        <ProgressBar label="Mercado" value={1} max={2} tone="needs" detail="R$ ••••• de R$ •••••" />
        <StatCard title="Gastos" cents={100} tone="expense" hint="R$ ••••• ainda previsto" />
      </>,
    )
    expect(spokenText(container)).not.toContain('•')
    expect(spokenText(container)).toContain('valor oculto de valor oculto')
    expect(spokenText(container)).toContain('valor oculto ainda previsto')
  })
})
