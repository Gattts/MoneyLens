import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { card, entry } from '@/features/today/test-data'
import { api, ApiError } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Card, Category, Transaction, TransactionDraft } from '@/lib/types'

import { INSTALLMENT_PROBLEM, toCreatePayload, toFormValues } from './draft'
import { UnderstoodCard } from './UnderstoodCard'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      categories: { ...original.api.categories, list: vi.fn() },
      cards: { ...original.api.cards, list: vi.fn() },
      transactions: { ...original.api.transactions, create: vi.fn() },
    },
  }
})

const TODAY = '2026-12-29'
const base: TransactionDraft = {
  description: 'Almoço',
  kind: 'expense',
  amount_cents: 3200,
  installments: 1,
  date: TODAY,
  payment_method: 'credit_card',
  card_id: 1,
  category_id: 10,
}

function category(overrides: Partial<Category>): Category {
  return {
    id: 1,
    name: 'Comida fora',
    icon: '🍽️',
    description: '',
    kind: 'expense',
    default_bucket: 'wants',
    archived: false,
    ...overrides,
  }
}

const CATEGORIES = [
  category({ id: 10, name: 'Comida fora', icon: '🍽️', default_bucket: 'wants' }),
  category({ id: 11, name: 'Mercado', icon: '🛒', default_bucket: 'needs' }),
  category({ id: 20, name: 'Salário', icon: '💰', kind: 'income', default_bucket: null }),
  category({ id: 12, name: 'Arquivada', icon: '📦', archived: true }),
]
const CARDS = [
  card({ id: 1, name: 'Nubank' }),
  card({ id: 2, name: 'Inter' }),
  card({ id: 3, name: 'Velho', archived: true }),
]

/** O Intl separa "R$" do número com um espaço que não quebra; aqui, um espaço comum. */
const plain = (text: string | null) => text?.replace(/\s/g, ' ') ?? null
const named = (text: string) => (name: string) => plain(name) === text
const piece = (text: string) => screen.findByRole('button', { name: named(text) })
const options = (control: string) =>
  within(screen.getByRole('dialog', { name: control }))
    .getAllByRole('button')
    .map((option) => option.textContent)

function show(
  reading: Partial<TransactionDraft> = {},
  { cards = CARDS, hint = false }: { cards?: Card[]; hint?: boolean } = {},
) {
  vi.mocked(api.categories.list).mockResolvedValue(CATEGORIES)
  vi.mocked(api.cards.list).mockResolvedValue(cards)
  const handlers = { onSaved: vi.fn(), onCorrect: vi.fn(), onDismiss: vi.fn() }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <UnderstoodCard reading={{ ...base, ...reading }} today={TODAY} variant="today" hint={hint} {...handlers} />
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), client, unmount: view.unmount, ...handlers }
}

describe('UnderstoodCard', () => {
  beforeEach(() => {
    vi.mocked(api.transactions.create).mockReset().mockResolvedValue([entry()])
    vi.mocked(toast.success).mockReset()
  })
  afterEach(() => setValuesHidden(false))

  it('com a dica, o card diz para clicar num pedaço; sem ela, não diz nada', async () => {
    show({}, { hint: true })
    const region = await screen.findByRole('region', { name: 'Entendi assim' })
    expect(await within(region).findByText('Clique num pedaço para corrigir.')).toBeInTheDocument()
    cleanup()
    show()
    await piece('Valor: R$ 32,00')
    expect(screen.queryByText(/num pedaço para corrigir/)).not.toBeInTheDocument()
  })

  it('a dica espera os pedaços: com as categorias ainda chegando, ela não aparece', async () => {
    vi.mocked(api.categories.list).mockReturnValueOnce(new Promise(() => {}))
    vi.mocked(api.cards.list).mockResolvedValue(CARDS)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UnderstoodCard
          reading={base}
          today={TODAY}
          variant="today"
          hint
          onSaved={vi.fn()}
          onCorrect={vi.fn()}
          onDismiss={vi.fn()}
        />
      </QueryClientProvider>,
    )
    const region = await screen.findByRole('region', { name: 'Entendi assim' })
    await waitFor(() => expect(api.cards.list).toHaveBeenCalled())
    expect(within(region).queryByText('Clique num pedaço para corrigir.')).not.toBeInTheDocument()
  })

  it('na tela de toque, a dica diz tocar', async () => {
    const real = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) =>
      query === '(pointer: coarse)' ? ({ ...real(query), matches: true } as MediaQueryList) : real(query),
    )
    try {
      show({}, { hint: true })
      expect(await screen.findByText('Toque num pedaço para corrigir.')).toBeInTheDocument()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('a recusa com o card já fora da tela avisa num toast, com a descrição e o motivo', async () => {
    let refuse: (reason: unknown) => void = () => {}
    vi.mocked(api.transactions.create).mockReturnValue(new Promise((_, reject) => (refuse = reject)))
    vi.mocked(toast.error).mockReset()
    const { user, unmount } = show()
    await user.click(await screen.findByRole('button', { name: 'Salvar' }))
    unmount()
    await act(async () => refuse(new ApiError(422, 'Categoria arquivada.')))
    expect(toast.error).toHaveBeenCalledWith('O lançamento "Almoço" não foi salvo. Categoria arquivada.')
  })

  it('a recusa com o card na tela fica no card, sem toast', async () => {
    vi.mocked(api.transactions.create).mockRejectedValue(new ApiError(422, 'Categoria arquivada.'))
    vi.mocked(toast.error).mockReset()
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Categoria arquivada.')).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('mostra o valor, a descrição e os pedaços, mesmo com os valores escondidos', async () => {
    setValuesHidden(true)
    show()
    const region = await screen.findByRole('region', { name: 'Entendi assim' })
    expect(within(region).getByText('Entendi assim:')).toBeInTheDocument()
    for (const name of [
      'Valor: R$ 32,00',
      'Descrição: Almoço',
      'Tipo: Despesa',
      'Categoria: 🍽️ Comida fora',
      'Pagamento: Nubank',
      'Dia: Hoje',
    ])
      expect(await within(region).findByRole('button', { name: named(name) })).toBeInTheDocument()
    expect(within(region).queryByRole('button', { name: /^Parcelas/ })).not.toBeInTheDocument()
  })

  it('anuncia a leitura sem tirar o foco', async () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    show()
    // A região já existe vazia ao montar: assim o leitor de tela anuncia quando o texto chega.
    const status = within(screen.getByRole('region', { name: 'Entendi assim' })).getByRole('status')
    expect(status).toHaveTextContent('')
    await waitFor(() =>
      expect(plain(status.textContent)).toBe('Entendi assim: Almoço, R$ 32,00, despesa, Comida fora, Nubank, hoje'),
    )
    expect(outside).toHaveFocus()
    outside.remove()
  })

  it('corrige o valor e a descrição', async () => {
    const { user, onDismiss } = show()
    await user.click(await piece('Valor: R$ 32,00'))
    const amount = screen.getByRole('textbox', { name: 'Valor' })
    expect(amount).toHaveFocus()
    await user.clear(amount)
    await user.type(amount, 'abc{Enter}')
    expect(screen.getByText('Valor inválido. Exemplo: 1.234,56')).toBeInTheDocument()
    expect(amount).toHaveAttribute('aria-invalid', 'true')
    await user.clear(amount)
    await user.type(amount, '45,50{Enter}')
    const corrected = await piece('Valor: R$ 45,50')
    expect(screen.queryByRole('textbox', { name: 'Valor' })).not.toBeInTheDocument()
    await waitFor(() => expect(corrected).toHaveFocus())

    // O Esc cancela o que foi digitado e fecha só o controle.
    await user.click(corrected)
    await user.type(screen.getByRole('textbox', { name: 'Valor' }), '99')
    await user.keyboard('{Escape}')
    expect(await piece('Valor: R$ 45,50')).toBeInTheDocument()
    expect(onDismiss).not.toHaveBeenCalled()

    await user.click(await piece('Descrição: Almoço'))
    const description = screen.getByRole('textbox', { name: 'Descrição' })
    await user.clear(description)
    await user.type(description, 'Almoço com a equipe')
    await user.click(screen.getByRole('button', { name: 'Pronto' }))
    expect(await piece('Descrição: Almoço com a equipe')).toBeInTheDocument()
  })

  it('corrige o tipo', async () => {
    const { user } = show()
    await user.click(await piece('Tipo: Despesa'))
    await user.click(screen.getByRole('button', { name: 'Receita' }))
    expect(await piece('Tipo: Receita')).toBeInTheDocument()
    expect(await piece('Categoria: Escolha a categoria')).toBeInTheDocument()
    expect(await piece('Pagamento: Pix')).toBeInTheDocument()
  })

  it('a categoria lista só as ativas do tipo', async () => {
    const { user } = show()
    await user.click(await piece('Categoria: 🍽️ Comida fora'))
    expect(options('Categoria')).toEqual(['🍽️ Comida fora', '🛒 Mercado'])
    expect(screen.getByRole('button', { name: '🍽️ Comida fora' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '🛒 Mercado' }))
    expect(await piece('Categoria: 🛒 Mercado')).toBeInTheDocument()
  })

  it('o pagamento lista as formas e os cartões ativos', async () => {
    const { user } = show()
    await user.click(await piece('Pagamento: Nubank'))
    expect(options('Pagamento')).toEqual(['Pix', 'Débito', 'Dinheiro', 'Boleto', 'Transferência', 'Nubank', 'Inter'])
    await user.click(screen.getByRole('button', { name: 'Inter' }))
    expect(await piece('Pagamento: Inter')).toBeInTheDocument()

    // Na receita, sem cartões.
    await user.click(await piece('Tipo: Despesa'))
    await user.click(screen.getByRole('button', { name: 'Receita' }))
    await user.click(await piece('Pagamento: Pix'))
    expect(options('Pagamento')).toEqual(['Pix', 'Débito', 'Dinheiro', 'Boleto', 'Transferência'])
  })

  it('"Qual cartão?": os cartões vêm primeiro, com o título Cartões à vista', async () => {
    const { user } = show({ payment_method: 'credit_card', card_id: null })
    await user.click(await piece('Pagamento: Qual cartão?'))
    expect(options('Pagamento')).toEqual(['Nubank', 'Inter', 'Pix', 'Débito', 'Dinheiro', 'Boleto', 'Transferência'])
    const dialog = screen.getByRole('dialog', { name: 'Pagamento' })
    expect(within(dialog).getByRole('group', { name: 'Cartões' })).toHaveTextContent(/^Cartões/)
    await user.click(screen.getByRole('button', { name: 'Inter' }))
    expect(await piece('Pagamento: Inter')).toBeInTheDocument()
  })

  it('com o cartão já escolhido, as formas vêm primeiro, e os cartões continuam com o título', async () => {
    const { user } = show()
    await user.click(await piece('Pagamento: Nubank'))
    const dialog = screen.getByRole('dialog', { name: 'Pagamento' })
    expect(within(dialog).getByRole('group', { name: 'Cartões' })).toHaveTextContent(/^Cartões/)
  })

  it('conta sem cartão: pergunta qual e lista só as cinco formas', async () => {
    const { user } = show({ card_id: null }, { cards: [] })
    await user.click(await piece('Pagamento: Qual cartão?'))
    expect(options('Pagamento')).toEqual(['Pix', 'Débito', 'Dinheiro', 'Boleto', 'Transferência'])
  })

  it('o dia', async () => {
    const { user } = show()
    await user.click(await piece('Dia: Hoje'))
    await user.click(screen.getByRole('button', { name: 'Ontem' }))
    expect(await piece('Dia: Ontem')).toBeInTheDocument()

    await user.click(await piece('Dia: Ontem'))
    const field = screen.getByLabelText('Escolher a data')
    expect(field).toHaveAttribute('min', '2000-01-01')
    expect(field).toHaveAttribute('max', '2100-12-31')
    fireEvent.change(field, { target: { value: '2026-12-01' } })
    expect(await piece('Dia: 01/12')).toBeInTheDocument()
    // Fora do intervalo, não vale; e o controle continua aberto.
    fireEvent.change(field, { target: { value: '1999-12-31' } })
    expect(await piece('Dia: 01/12')).toBeInTheDocument()
    expect(screen.getByLabelText('Escolher a data')).toBeInTheDocument()
  })

  it('no controle do dia, o escolhido (Hoje ou Ontem) mostra o ✓', async () => {
    const { user } = show()
    await user.click(await piece('Dia: Hoje'))
    expect(screen.getByRole('button', { name: 'Hoje' }).querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Ontem' }).querySelector('svg')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Ontem' }))
    await user.click(await piece('Dia: Ontem'))
    expect(screen.getByRole('button', { name: 'Ontem' }).querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Hoje' }).querySelector('svg')).toBeNull()
  })

  it('as parcelas', async () => {
    const { user } = show({ installments: 3, amount_cents: 30000 })
    await user.click(await piece('Parcelas: 3× de R$ 100,00'))
    const count = screen.getByRole('spinbutton', { name: 'Parcelas' })
    expect(count).toHaveAttribute('min', '1')
    expect(count).toHaveAttribute('max', '48')
    await user.clear(count)
    await user.type(count, '49{Enter}')
    expect(screen.getByText('Use de 1 a 48 parcelas.')).toBeInTheDocument()
    await user.clear(count)
    await user.type(count, '2{Enter}')
    expect(await piece('Parcelas: 2× de R$ 150,00')).toBeInTheDocument()
  })

  it('com uma parcela só, o pedaço das parcelas some e o foco vai para o do dia, ao lado', async () => {
    const { user } = show({ installments: 3, amount_cents: 30000 })
    await user.click(await piece('Parcelas: 3× de R$ 100,00'))
    const count = screen.getByRole('spinbutton', { name: 'Parcelas' })
    await user.clear(count)
    await user.type(count, '1{Enter}')
    expect(screen.queryByRole('button', { name: /^Parcelas/ })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: named('Dia: Hoje') })).toHaveFocus())
  })

  it('o que falta aparece com ícone e texto', async () => {
    show({ amount_cents: null })
    const amount = await piece('Valor: Quanto foi?')
    expect(amount.querySelector('svg')).not.toBeNull()
    expect(screen.getByText('Para salvar, falta o valor.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  })

  it('parcelas no débito', async () => {
    show({ installments: 3, payment_method: 'debit', card_id: null })
    expect(await screen.findByText(INSTALLMENT_PROBLEM)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  })

  it('"Salvar" grava uma vez, mesmo com clique duplo', async () => {
    let finish: (created: Transaction[]) => void = () => {}
    vi.mocked(api.transactions.create).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { user, onSaved } = show()
    await user.dblClick(await screen.findByRole('button', { name: 'Salvar' }))
    expect(api.transactions.create).toHaveBeenCalledTimes(1)
    expect(api.transactions.create).toHaveBeenCalledWith(toCreatePayload(base))
    expect(onSaved).not.toHaveBeenCalled()
    await act(async () => finish([entry()]))
    expect(toast.success).toHaveBeenCalledWith('Lançamento salvo.')
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('enquanto grava, "Corrigir" fica desligado: a janela não abre com o lançamento já indo', async () => {
    let finish: (created: Transaction[]) => void = () => {}
    vi.mocked(api.transactions.create).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { user, onCorrect } = show()
    await user.click(await screen.findByRole('button', { name: 'Salvar' }))
    const correct = screen.getByRole('button', { name: 'Corrigir' })
    expect(correct).toBeDisabled()
    await user.click(correct)
    expect(onCorrect).not.toHaveBeenCalled()
    await act(async () => finish([entry()]))
  })

  it('depois de salvar, manda atualizar os dados das telas (a Hoje mostra o lançamento novo)', async () => {
    const { user, client, onSaved } = show()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    await user.click(await screen.findByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(invalidate).toHaveBeenCalledTimes(1)
  })

  it('com parcelas, o aviso diz quantas', async () => {
    vi.mocked(api.transactions.create).mockResolvedValue([entry({ id: 1 }), entry({ id: 2 }), entry({ id: 3 })])
    const { user, onSaved } = show({ installments: 3 })
    await user.click(await screen.findByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(toast.success).toHaveBeenCalledWith('Compra lançada em 3 parcelas.')
  })

  it('a recusa do servidor aparece no card', async () => {
    vi.mocked(api.transactions.create).mockRejectedValueOnce(
      new ApiError(422, 'x', { category_id: 'Escolha uma categoria de despesa.' }),
    )
    const { user, onSaved } = show()
    await user.click(await screen.findByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha uma categoria de despesa.')
    expect(screen.getByRole('region', { name: 'Entendi assim' })).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Corrigir' })).toBeEnabled()

    // Sem erro de campo, a mensagem do servidor; e dá para tentar de novo.
    vi.mocked(api.transactions.create).mockRejectedValueOnce(new ApiError(500, 'O servidor não respondeu.'))
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('O servidor não respondeu.'))
    expect(api.transactions.create).toHaveBeenCalledTimes(2)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('corrigir um pedaço tira a recusa do servidor, que era do rascunho anterior', async () => {
    vi.mocked(api.transactions.create).mockRejectedValueOnce(
      new ApiError(422, 'x', { category_id: 'Escolha uma categoria de despesa.' }),
    )
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha uma categoria de despesa.')
    await user.click(await piece('Categoria: 🍽️ Comida fora'))
    await user.click(screen.getByRole('button', { name: '🛒 Mercado' }))
    expect(await piece('Categoria: 🛒 Mercado')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('"Corrigir" entrega o rascunho corrigido', async () => {
    const { user, onCorrect } = show()
    await user.click(await piece('Descrição: Almoço'))
    const description = screen.getByRole('textbox', { name: 'Descrição' })
    await user.clear(description)
    await user.type(description, 'Jantar{Enter}')
    await user.click(await screen.findByRole('button', { name: 'Corrigir' }))
    expect(onCorrect).toHaveBeenCalledWith(toFormValues({ ...base, description: 'Jantar' }, CATEGORIES))
  })

  it('o X e o Esc fecham sem gravar', async () => {
    const { user, onDismiss } = show()
    await user.click(await screen.findByRole('button', { name: 'Fechar' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    screen.getByRole('button', { name: 'Salvar' }).focus()
    await user.keyboard('{Escape}')
    expect(onDismiss).toHaveBeenCalledTimes(2)
    expect(api.transactions.create).not.toHaveBeenCalled()
  })

  it('o Esc fecha de dentro para fora', async () => {
    const { user, onDismiss } = show()
    const chosen = await piece('Categoria: 🍽️ Comida fora')
    await user.click(chosen)
    expect(screen.getByRole('dialog', { name: 'Categoria' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Categoria' })).not.toBeInTheDocument()
    await waitFor(() => expect(chosen).toHaveFocus())
    expect(onDismiss).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
