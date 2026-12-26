import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { setValuesHidden } from '@/lib/hidden-values'
import type { Card, InvoiceLine } from '@/lib/types'
import { expectNoMaskSpoken } from '@/test/spoken-text'

import { IdentifiedSection } from './IdentifiedSection'
import { ImportActions } from './ImportActions'
import { AppTotalCheck, InvoiceImportPage } from './InvoiceImportPage'
import { SkippedSection } from './SkippedSection'
import { StandbySection } from './StandbySection'
import { category, detail, line, statement } from './test-data'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...original,
    api: {
      ...original.api,
      invoiceLines: { update: vi.fn(), include: vi.fn(), ignore: vi.fn(), registerPayment: vi.fn() },
      cards: { ...original.api.cards, invoiceMonth: vi.fn(), list: vi.fn() },
      invoices: { ...original.api.invoices, get: vi.fn() },
      categories: { ...original.api.categories, list: vi.fn() },
    },
  }
})

function renderWithQueries(element: ReactElement) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {element}
    </QueryClientProvider>,
  )
}

const update = vi.mocked(api.invoiceLines.update)
const include = vi.mocked(api.invoiceLines.include)
const ignore = vi.mocked(api.invoiceLines.ignore)
const registerPayment = vi.mocked(api.invoiceLines.registerPayment)
const CATEGORIES = [category({ id: 10, name: 'Lazer' }), category({ id: 12, name: 'Salário', kind: 'income' })]
const PENDING = [
  line({ id: 1, merchant_key: 'LOJA NOVA', description: 'LOJA NOVA', amount_cents: 1000 }),
  line({ id: 2, merchant_key: 'LOJA NOVA', description: 'LOJA NOVA', amount_cents: 500 }),
]

describe('StandbySection', () => {
  beforeEach(() => {
    update.mockReset().mockResolvedValue(detail({}))
  })

  it('só oferece categorias de despesa e resolver com lembrar envia um PUT só', async () => {
    const user = userEvent.setup()
    const onChanged = vi.fn()
    render(<StandbySection lines={PENDING} categories={CATEGORIES} onChanged={onChanged} />)
    expect(screen.getByText('2×')).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Salário/ })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Categoria de LOJA NOVA'), '10')
    await user.click(screen.getByRole('button', { name: 'Resolver' }))
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(1, { category_id: 10, remember: true })
    expect(onChanged).toHaveBeenCalled()
  })

  it('resolver sem lembrar envia um PUT por linha', async () => {
    const user = userEvent.setup()
    render(<StandbySection lines={PENDING} categories={CATEGORIES} onChanged={vi.fn()} />)
    await user.selectOptions(screen.getByLabelText('Categoria de LOJA NOVA'), '10')
    await user.click(screen.getByLabelText('Lembrar LOJA NOVA nas próximas faturas'))
    await user.click(screen.getByRole('button', { name: 'Resolver' }))
    expect(update.mock.calls).toEqual([
      [1, { category_id: 10, remember: false }],
      [2, { category_id: 10, remember: false }],
    ])
  })

  it('pede a categoria antes de resolver', async () => {
    const user = userEvent.setup()
    render(<StandbySection lines={PENDING} categories={CATEGORIES} onChanged={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Resolver' }))
    expect(screen.getByText('Escolha a categoria.')).toBeInTheDocument()
    expect(update).not.toHaveBeenCalled()
  })
})

describe('StandbySection no extrato', () => {
  const MARIA = [
    line({ id: 3, merchant_key: 'MARIA', description: 'MARIA', is_credit: true, amount_cents: 5000 }),
    line({ id: 4, merchant_key: 'MARIA', description: 'MARIA', amount_cents: 3000 }),
    line({ id: 5, merchant_key: 'MARIA', description: 'MARIA', amount_cents: 2000 }),
  ]

  it('entrada e saída do mesmo nome ficam em grupos separados, cada um com as categorias do seu tipo', () => {
    render(<StandbySection lines={MARIA} categories={CATEGORIES} onChanged={vi.fn()} />)
    const income = screen.getByLabelText('Categoria de MARIA (entrada)')
    const expense = screen.getByLabelText('Categoria de MARIA')
    expect(within(income).queryByRole('option', { name: /Salário/ })).toBeInTheDocument()
    expect(within(income).queryByRole('option', { name: /Lazer/ })).not.toBeInTheDocument()
    expect(within(expense).queryByRole('option', { name: /Lazer/ })).toBeInTheDocument()
    expect(within(expense).queryByRole('option', { name: /Salário/ })).not.toBeInTheDocument()
  })

  it('não lançar tira todas as linhas do grupo', async () => {
    ignore.mockReset().mockResolvedValue(detail({}))
    const user = userEvent.setup()
    const onChanged = vi.fn()
    render(<StandbySection lines={MARIA} categories={CATEGORIES} onChanged={onChanged} />)
    await user.click(screen.getByRole('button', { name: 'Não lançar MARIA' }))
    expect(ignore.mock.calls).toEqual([[4], [5]])
    expect(onChanged).toHaveBeenCalled()
  })
})

describe('SkippedSection', () => {
  it('possível duplicado oferece importar mesmo assim', async () => {
    include.mockReset().mockResolvedValue(detail({}))
    const user = userEvent.setup()
    const onChanged = vi.fn()
    const lines = [
      line({ id: 7, status: 'skipped', skip_reason: 'duplicate', description: 'UBER *TRIP' }),
      line({ id: 8, status: 'skipped', skip_reason: 'payment', description: 'PAGAMENTO ON LINE' }),
    ]
    renderWithQueries(<SkippedSection lines={lines} onChanged={onChanged} />)
    await user.click(screen.getByText('Fora da importação (2)'))
    expect(screen.getByText('Pagamento da fatura')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Importar mesmo assim' })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Importar mesmo assim' }))
    expect(include).toHaveBeenCalledWith(7)
    expect(onChanged).toHaveBeenCalled()
  })
})

describe('parcela já lançada fora da importação', () => {
  it('a que a trava deixou solta, sem lançamento ligado, não diz já lançada e pede para lançar à mão', async () => {
    const user = userEvent.setup()
    const parcel: Partial<InvoiceLine> = {
      status: 'skipped',
      skip_reason: 'existing_installment',
      installment_number: 4,
      installment_total: 10,
    }
    const lines = [
      line({ ...parcel, id: 7, description: 'TV LOJA', transaction_id: 42 }),
      line({ ...parcel, id: 8, description: 'SOFA LOJA', transaction_id: null }),
    ]
    renderWithQueries(<SkippedSection lines={lines} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (2)'))
    const item = (text: string) => screen.getAllByRole('listitem').find((li) => li.textContent?.includes(text))!
    expect(within(item('TV LOJA')).getByText('Parcela já lançada')).toBeInTheDocument()
    expect(within(item('SOFA LOJA')).queryByText('Parcela já lançada')).not.toBeInTheDocument()
    expect(item('SOFA LOJA').textContent).toMatch(/parcela 4\/10 .*lance à mão/)
  })
})

describe('valor das linhas da importação', () => {
  const arrowOf = (text: string) => {
    const amount = screen.getByText(new RegExp(text)).querySelector('.tabular-nums')
    return {
      text: amount?.textContent,
      income: amount?.classList.contains('text-income'),
      expense: amount?.classList.contains('text-expense'),
    }
  }

  it('fora da importação, o crédito leva ↑ de entrada e a compra leva ↓ de saída', async () => {
    const user = userEvent.setup()
    const lines = [
      line({ id: 7, status: 'skipped', skip_reason: 'ignored', description: 'ESTORNO LOJA', is_credit: true }),
      line({ id: 8, status: 'skipped', skip_reason: 'ignored', description: 'PADARIA', amount_cents: 2_500 }),
    ]
    renderWithQueries(<SkippedSection lines={lines} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (2)'))
    expect(arrowOf('ESTORNO LOJA')).toEqual({ text: 'entrada, ↑ R$\u00a010,00', income: true, expense: false })
    expect(arrowOf('PADARIA')).toEqual({ text: 'saída, ↓ R$\u00a025,00', income: false, expense: true })
  })

  it('nos identificados, o crédito leva ↑ de entrada e a compra leva ↓ de saída', () => {
    const lines = [
      line({ id: 7, status: 'identified', category_id: 10, description: 'ESTORNO LOJA', is_credit: true }),
      line({ id: 8, status: 'identified', category_id: 10, description: 'PADARIA', amount_cents: 2_500 }),
    ]
    renderWithQueries(<IdentifiedSection lines={lines} categories={CATEGORIES} onChanged={vi.fn()} />)
    expect(arrowOf('ESTORNO LOJA')).toEqual({ text: 'entrada, ↑ R$\u00a010,00', income: true, expense: false })
    expect(arrowOf('PADARIA')).toEqual({ text: 'saída, ↓ R$\u00a025,00', income: false, expense: true })
  })
})

describe('SkippedSection no extrato', () => {
  it('traz de volta o que você não lançou, importa o que outro extrato já trouxe e aponta a fixa', async () => {
    include.mockReset().mockResolvedValue(detail({}))
    const user = userEvent.setup()
    const lines = [
      line({ id: 7, status: 'skipped', skip_reason: 'ignored', description: 'CARLOS' }),
      line({ id: 8, status: 'skipped', skip_reason: 'already_imported', description: 'PADARIA' }),
      line({ id: 9, status: 'skipped', skip_reason: 'duplicate', description: 'EMPRESA X', duplicate_of: 'Salário' }),
    ]
    renderWithQueries(<SkippedSection lines={lines} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (3)'))
    expect(screen.getByText('Já importada em outro extrato')).toBeInTheDocument()
    expect(screen.getByText('Parece a fixa Salário: confirme a fixa no Início.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Voltar para o standby' }))
    expect(include).toHaveBeenCalledWith(7)
    expect(screen.getAllByRole('button', { name: 'Importar mesmo assim' })).toHaveLength(2)
  })

  it('mostra o resumo do dinheiro guardado', async () => {
    const user = userEvent.setup()
    const lines = [line({ id: 1, status: 'skipped', skip_reason: 'investment', description: 'Aplicação RDB' })]
    render(
      <SkippedSection lines={lines} investment={{ applied_cents: 105000, redeemed_cents: 2700 }} onChanged={vi.fn()} />,
    )
    await user.click(screen.getByText('Fora da importação (1)'))
    expect(screen.getByText(/^Aplicou/).textContent?.replace(/\s/g, ' ')).toBe(
      'Aplicou R$ 1.050,00, resgatou R$ 27,00.',
    )
    expect(screen.getByText('Investimento ou cofrinho (veja o resumo acima)')).toBeInTheDocument()
  })
})

describe('SkippedSection, pagamento de fatura', () => {
  const CARDS = [{ id: 3, name: 'Inter', archived: false, closing_day: 20 }] as Card[]
  const suggestion = { card_id: 3, card_name: 'Inter', invoice_month: '2026-10', due_date: '2026-11-07' }

  // Em 05/11, a fatura aberta do Inter (fecha dia 20) é a de novembro; quem diz é o backend.
  beforeEach(() => {
    vi.mocked(api.cards.invoiceMonth).mockReset().mockResolvedValue({ month: '2026-11' })
  })

  it('com sugestão: registra o pagamento na fatura sugerida ou devolve a linha', async () => {
    registerPayment.mockReset().mockResolvedValue(detail({}))
    include.mockReset().mockResolvedValue(detail({}))
    const user = userEvent.setup()
    const lines = [
      line({
        id: 4,
        status: 'skipped',
        skip_reason: 'card_payment',
        date: '2026-11-05',
        payment_suggestion: suggestion,
      }),
    ]
    renderWithQueries(<SkippedSection lines={lines} cards={CARDS} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (1)'))
    expect(screen.getByText('Parece o pagamento da fatura Inter (venc. 07/11)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Registrar pagamento' }))
    expect(registerPayment).toHaveBeenCalledWith(4, { card_id: 3, invoice_month: '2026-10' })
    await user.click(screen.getByRole('button', { name: 'Não é pagamento' }))
    expect(include).toHaveBeenCalledWith(4)
  })

  it('sem sugestão: escolhe o cartão e a fatura', async () => {
    registerPayment.mockReset().mockResolvedValue(detail({}))
    const user = userEvent.setup()
    const lines = [line({ id: 5, status: 'skipped', skip_reason: 'card_payment', date: '2026-11-05' })]
    renderWithQueries(<SkippedSection lines={lines} cards={CARDS} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (1)'))
    expect(screen.getByRole('button', { name: 'Registrar pagamento' })).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Cartão do pagamento'), '3')
    await screen.findByRole('option', { name: /novembro/i })
    await user.selectOptions(screen.getByLabelText('Fatura paga'), '2026-10')
    await user.click(screen.getByRole('button', { name: 'Registrar pagamento' }))
    expect(registerPayment).toHaveBeenCalledWith(5, { card_id: 3, invoice_month: '2026-10' })
  })

  it('pagamento já registrado aparece como registrado, sem ações', async () => {
    const user = userEvent.setup()
    const lines = [
      line({ id: 6, status: 'skipped', skip_reason: 'card_payment', payment_id: 9 }),
      line({ id: 7, status: 'skipped', skip_reason: 'payment', payment_id: 10 }),
    ]
    renderWithQueries(<SkippedSection lines={lines} cards={CARDS} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (2)'))
    expect(screen.getByText('Pagamento de fatura (registrado)')).toBeInTheDocument()
    expect(screen.getByText('Pagamento da fatura anterior (registrado)')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('linha com o valor de um pagamento feito à mão aparece como já registrada', async () => {
    const user = userEvent.setup()
    const lines = [
      line({ id: 8, status: 'skipped', skip_reason: 'card_payment', manual_payment: true }),
      line({ id: 9, status: 'skipped', skip_reason: 'duplicate', manual_payment: true }),
    ]
    renderWithQueries(<SkippedSection lines={lines} cards={CARDS} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (2)'))
    expect(screen.getAllByText('Já registrado à mão')).toHaveLength(2)
  })

  it('linha que a fatura do cartão já registrou aparece assim e só oferece É outro pagamento', async () => {
    const user = userEvent.setup()
    const lines = [line({ id: 8, status: 'skipped', skip_reason: 'card_payment', invoice_payment: true })]
    renderWithQueries(<SkippedSection lines={lines} cards={CARDS} onChanged={vi.fn()} />)
    await user.click(screen.getByText('Fora da importação (1)'))
    expect(screen.getByText('Já registrado pela fatura do cartão')).toBeInTheDocument()
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['É outro pagamento'])
  })
})

describe('ImportActions', () => {
  const identified = [line({ id: 1, status: 'identified', category_id: 10 })]

  it('antes de confirmar mostra Confirmar N e Descartar leitura', () => {
    render(
      <ImportActions invoice={detail({ lines: identified })} busy={false} onConfirm={vi.fn()} onDelete={vi.fn()} />,
    )
    expect(screen.getByRole('button', { name: 'Confirmar 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Descartar leitura' })).toBeInTheDocument()
  })

  it('na fatura do cartão sem linha identificada, mostra Confirmar fatura e confirma', async () => {
    const onConfirm = vi.fn()
    const lines = [
      line({ id: 1, status: 'skipped', skip_reason: 'duplicate' }),
      line({ id: 2, status: 'skipped', skip_reason: 'existing_installment' }),
    ]
    render(<ImportActions invoice={detail({ lines })} busy={false} onConfirm={onConfirm} onDelete={vi.fn()} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirmar fatura' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('no extrato sem linha identificada, não mostra Confirmar', () => {
    const skipped = statement({ lines: [line({ status: 'skipped', skip_reason: 'already_imported' })] })
    render(<ImportActions invoice={skipped} busy={false} onConfirm={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Confirmar/ })).not.toBeInTheDocument()
  })

  it('enquanto confirma, Descartar leitura fica travado', () => {
    render(<ImportActions invoice={detail({ lines: identified })} busy onConfirm={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Descartar leitura' })).toBeDisabled()
  })

  it('depois de confirmar só mostra Desfazer importação', () => {
    const confirmed = detail({ confirmed_at: '2026-10-28T13:00:00Z', lines: identified })
    render(<ImportActions invoice={confirmed} busy={false} onConfirm={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Confirmar/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Desfazer importação' })).toBeInTheDocument()
  })
})

describe('AppTotalCheck', () => {
  const text = () => (document.body.textContent ?? '').replace(/\s/g, ' ')
  const confirmed = { confirmed_at: '2026-10-28T13:00:00Z', total_cents: 125_000 }

  it('fatura confirmada com o mesmo total do app diz que conferiu', () => {
    render(<AppTotalCheck invoice={detail({ ...confirmed, app_total_cents: 125_000 })} />)
    expect(text()).toBe('Conferido: no app, esta fatura soma R$ 1.250,00, o mesmo do total impresso.')
  })

  it('fatura confirmada com total diferente mostra os dois, a diferença em âmbar e onde olhar', () => {
    render(<AppTotalCheck invoice={detail({ ...confirmed, app_total_cents: 123_000 })} />)
    expect(text()).toBe(
      'No app: R$ 1.230,00 · Na fatura: R$ 1.250,00 · Diferença: R$ 20,00. Confira as linhas que ficaram de ' +
        'fora (créditos sem compra e standby também contam aqui) e as compras lançadas à mão nesta fatura.',
    )
    expect(document.querySelector('.text-income, .text-expense')).toBeNull()
    const difference = document.querySelector('.text-warning')
    expect((difference?.textContent ?? '').replace(/\s/g, ' ')).toBe('Diferença: R$ 20,00')
  })

  it('fatura com mais crédito que compras mostra o impresso como crédito, sem "-R$"', () => {
    render(<AppTotalCheck invoice={detail({ ...confirmed, total_cents: -4_000, app_total_cents: 1_000 })} />)
    expect(text()).toContain('No app: R$ 10,00 · Na fatura: crédito de R$ 40,00 · Diferença: R$ 50,00.')
    expect(text()).not.toMatch(/-\s?R\$/)
  })

  // O Inter imprime só os débitos: a compra que um estorno da mesma fatura anulou fica no impresso, e não no app.
  const refunded = { ...confirmed, total_cents: 3_390, expected_cents: 1_000 }

  it('no Inter com estorno, o app igual ao esperado confere e diz quanto o estorno anulou', () => {
    render(<AppTotalCheck invoice={detail({ ...refunded, app_total_cents: 1_000 })} />)
    expect(text()).toBe(
      'Conferido: no app, esta fatura soma R$ 10,00, o total impresso menos R$ 23,90 de compras anuladas por estorno.',
    )
    expect(document.querySelector('.text-warning')).toBeNull()
  })

  it('no Inter com estorno, a diferença é contada contra o esperado', () => {
    render(<AppTotalCheck invoice={detail({ ...refunded, app_total_cents: 500 })} />)
    expect(text()).toBe(
      'No app: R$ 5,00 · Esperado: R$ 10,00 (o total impresso, R$ 33,90, menos R$ 23,90 de compras anuladas por ' +
        'estorno) · Diferença: R$ 5,00. Confira as linhas que ficaram de fora (créditos sem compra e standby também ' +
        'contam aqui) e as compras lançadas à mão nesta fatura.',
    )
    const difference = document.querySelector('.text-warning')
    expect((difference?.textContent ?? '').replace(/\s/g, ' ')).toBe('Diferença: R$ 5,00')
  })

  // A compra estornada também foi lançada à mão: o app soma o impresso, e o esperado vem antes para não parecer
  // que bateu.
  it('no Inter com estorno, o app igual ao impresso pede para apagar o lançamento à mão', () => {
    render(
      <AppTotalCheck
        invoice={detail({ ...confirmed, total_cents: 21_490, expected_cents: 1_500, app_total_cents: 21_490 })}
      />,
    )
    expect(text()).toBe(
      'No app: R$ 214,90 · Esperado: R$ 15,00 (o total impresso, R$ 214,90, menos R$ 199,90 de compras anuladas ' +
        'por estorno) · Diferença: R$ 199,90. Confira as linhas que ficaram de fora (créditos sem compra e standby ' +
        'também contam aqui) e as compras lançadas à mão nesta fatura. Se você lançou à mão uma compra que o ' +
        'estorno anulou, apague esse lançamento.',
    )
  })

  it('com o esperado igual ao impresso, os textos são os de sempre', () => {
    render(<AppTotalCheck invoice={detail({ ...confirmed, expected_cents: 125_000, app_total_cents: 125_000 })} />)
    expect(text()).toBe('Conferido: no app, esta fatura soma R$ 1.250,00, o mesmo do total impresso.')
  })

  // A única compra da fatura foi estornada: o esperado é zero, e zero não é "o servidor não mandou".
  it('no Inter com tudo estornado, o esperado zero também confere', () => {
    render(
      <AppTotalCheck invoice={detail({ ...confirmed, total_cents: 2_390, expected_cents: 0, app_total_cents: 0 })} />,
    )
    expect(text()).toBe(
      'Conferido: no app, esta fatura soma R$ 0,00, o total impresso menos R$ 23,90 de compras anuladas por estorno.',
    )
  })

  it('com o olho fechado, o esperado e o que o estorno anulou também ficam ocultos', () => {
    setValuesHidden(true)
    try {
      render(<AppTotalCheck invoice={detail({ ...refunded, app_total_cents: 1_000 })} />)
      render(<AppTotalCheck invoice={detail({ ...refunded, app_total_cents: 500 })} />)
      expect(text()).toContain('compras anuladas por estorno')
      expect(text()).not.toMatch(/\d/)
    } finally {
      setValuesHidden(false)
    }
  })

  it('sem o total do app (não confirmada ou extrato), não mostra nada', () => {
    render(<AppTotalCheck invoice={detail({ total_cents: 125_000, app_total_cents: null })} />)
    render(<AppTotalCheck invoice={detail({ ...confirmed, source: 'account_statement', app_total_cents: null })} />)
    expect(text()).toBe('')
  })
})

describe('o texto da leitura no topo', () => {
  function renderImport(invoice: ReturnType<typeof detail>) {
    vi.mocked(api.categories.list).mockResolvedValue(CATEGORIES)
    vi.mocked(api.cards.list).mockResolvedValue([])
    vi.mocked(api.invoices.get).mockResolvedValue(invoice)
    renderWithQueries(
      <MemoryRouter initialEntries={['/faturas/5']}>
        <Routes>
          <Route path="/faturas/:id" element={<InvoiceImportPage />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('antes de confirmar, a fatura diz que a soma confere com o impresso', async () => {
    renderImport(detail({ lines: [line({ id: 1, status: 'identified', category_id: 10 })] }))
    expect(await screen.findByText('Soma confere com o total impresso na fatura.')).toBeInTheDocument()
  })

  it('depois de confirmar, diz que a leitura bate, para não brigar com a diferença do app logo abaixo', async () => {
    renderImport(
      detail({
        confirmed_at: '2026-10-28T13:00:00Z',
        total_cents: 125_000,
        app_total_cents: 123_000,
        lines: [line({ id: 1, status: 'identified', category_id: 10 })],
      }),
    )
    expect(
      await screen.findByText('A leitura bate com o total impresso na fatura. Fatura confirmada.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Soma confere/)).not.toBeInTheDocument()
  })

  it('o extrato confirmado segue com a soma dos totais impressos', async () => {
    renderImport(statement({ confirmed_at: '2026-10-28T13:00:00Z', lines: [line({ id: 1, status: 'identified' })] }))
    expect(
      await screen.findByText('Soma confere com os totais impressos no extrato. Extrato confirmado.'),
    ).toBeInTheDocument()
  })
})

describe('olho fechado', () => {
  it('com o olho fechado, nenhum valor é lido como bolinhas', async () => {
    setValuesHidden(true)
    try {
      vi.mocked(api.categories.list).mockResolvedValue(CATEGORIES)
      vi.mocked(api.cards.list).mockResolvedValue([])
      vi.mocked(api.invoices.get).mockResolvedValue(
        detail({
          confirmed_at: '2026-10-28T13:00:00Z',
          app_total_cents: 7_000,
          lines: [
            line({ id: 1, status: 'identified', category_id: 10, description: 'UBER' }),
            line({ id: 2, status: 'pending', description: 'LOJA NOVA' }),
            line({ id: 3, status: 'skipped', skip_reason: 'ignored', description: 'ESTORNO', is_credit: true }),
          ],
        }),
      )
      renderWithQueries(
        <MemoryRouter initialEntries={['/faturas/5']}>
          <Routes>
            <Route path="/faturas/:id" element={<InvoiceImportPage />} />
          </Routes>
        </MemoryRouter>,
      )
      await screen.findByText(/^No app/)
      expectNoMaskSpoken()
    } finally {
      setValuesHidden(false)
    }
  })
})
