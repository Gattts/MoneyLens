import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { leftover, withoutBalance } from '@/features/dashboard/test-data'

import { card } from './test-data'
import { NOTICES_KEY, dismissNotice, dismissedKeys, pendingNotices, staleNoticeText } from './today-notices'

const staleOn = (last: string | null) =>
  leftover({
    balance: { amount_cents: 60_000, as_of: '2026-11-20', stale: true },
    salary: { description: 'Salário', amount_cents: 200_000, next_date: '2026-12-25', last_date: last },
  })

describe('pendingNotices', () => {
  it('a ordem é saldo antigo, datas, importação parada e salário', () => {
    const stale = leftover({ balance: { amount_cents: 60_000, as_of: '2026-11-20', stale: true }, salary: null })
    const cards = [
      card({ id: 1, name: 'Nubank', check_dates: true }),
      card({ id: 2, check_dates: false }),
      card({ id: 3, name: 'Velho', check_dates: true, archived: true }),
      card({ id: 4, name: 'Inter', check_dates: true }),
    ]
    expect(pendingNotices({ leftover: stale, cards, standbyCount: 2 }).map((notice) => notice.key)).toEqual([
      'saldo:2026-11-20',
      'datas:1:2026-10',
      'datas:4:2026-10',
      'standby:2',
      'salario',
    ])
  })

  it('com pendências, o primeiro aviso diz quantas são e leva às Pendências do Resumo', () => {
    const stale = staleOn('2026-11-15')
    const notices = pendingNotices({ leftover: stale, pendingCount: 3, today: '2026-12-30' })
    expect(notices[0]).toEqual({
      key: 'pendencias:3',
      title: 'Você tem 3 pendências',
      text: 'Confirme as fixas e marque as faturas pagas em Finanças.',
      actionLabel: 'Ver pendências',
      action: { kind: 'link', to: '/financas#pendencias' },
    })
    expect(notices[1].key).toBe('saldo:2026-11-20')
    expect(pendingNotices({ pendingCount: 1 })[0].title).toBe('Você tem 1 pendência')
    expect(pendingNotices({ pendingCount: 0 })).toEqual([])
  })

  it('cada aviso leva o título, o texto e a seta da tabela', () => {
    const notices = pendingNotices({
      leftover: leftover({ salary: null }),
      cards: [card({ name: 'Nubank', check_dates: true })],
      standbyCount: 3,
      today: '2026-10-15',
    })
    expect(notices.map(({ title, text, actionLabel }) => [title, text, actionLabel])).toEqual([
      [
        'Confira as datas da fatura de outubro do Nubank',
        'Veja no app do banco quando ela fecha e vence.',
        'Conferir datas',
      ],
      ['Uma importação tem itens parados', 'Resolva para eles virarem lançamentos.', 'Resolver importação'],
      ['Cadastre seu salário como fixa', 'Assim a conta vai até o dia do salário.', 'Cadastrar salário'],
    ])
    expect(notices[1].action).toEqual({ kind: 'link', to: '/faturas' })
    expect(notices[2].action).toEqual({ kind: 'link', to: '/fixas' })
  })

  it('o título das datas diz o mês da fatura aberta, com o ano quando é outro', () => {
    const cards = [card({ name: 'Nubank', check_dates: true })]
    expect(pendingNotices({ cards, today: '2027-01-02' })[0].title).toBe(
      'Confira as datas da fatura de outubro de 2026 do Nubank',
    )
  })

  it('sem saldo informado não há aviso de saldo', () => {
    expect(pendingNotices({ leftover: withoutBalance() }).map((notice) => notice.key)).toEqual([])
  })

  it('sem a sobra carregada, não pede o salário', () => {
    expect(pendingNotices({ cards: [], standbyCount: 0 })).toEqual([])
  })

  it('o título do saldo leva a data, e o texto não a repete', () => {
    const [notice] = pendingNotices({ leftover: staleOn(null) })
    expect(notice.title).toBe('Seu saldo é de 20/11')
    expect(notice.text).toBe('Atualize para a conta ficar certa.')
    expect(notice.actionLabel).toBe('Atualizar saldo')
    expect(notice.action).toEqual({ kind: 'balance' })
  })

  it('a seta das datas abre o Conferir datas quando dá para editar, e leva ao Resumo quando não dá', () => {
    const editable = card({ check_dates: true })
    const locked = card({
      id: 9,
      check_dates: true,
      current_invoice: { ...editable.current_invoice, can_edit_closing: false, can_edit_due: false },
    })
    expect(pendingNotices({ cards: [editable] })[0].action).toEqual({ kind: 'dates', card: editable })
    expect(pendingNotices({ cards: [locked] })[0].action).toEqual({ kind: 'link', to: '/financas' })
  })

  // A fatura aberta costuma deixar mudar só uma das datas (o fechamento já passou, ou o vencimento veio do banco): a
  // janela ainda serve para a outra.
  it.each([
    [true, false],
    [false, true],
  ])(
    'com só uma das datas editável (fechamento %s, vencimento %s), a seta ainda abre o Conferir datas',
    (closing, due) => {
      const base = card({ check_dates: true })
      const partial = card({
        check_dates: true,
        current_invoice: { ...base.current_invoice, can_edit_closing: closing, can_edit_due: due },
      })
      expect(pendingNotices({ cards: [partial] })[0].action).toEqual({ kind: 'dates', card: partial })
    },
  )
})

describe('staleNoticeText', () => {
  it.each([
    [
      '2026-11-15',
      'O salário de 15/11 foi confirmado depois. Se ele entrou depois que você informou o saldo, atualize.',
    ],
    ['2026-11-25', 'É de antes do salário de 25/11. Atualize para a conta ficar certa.'],
    // O salário com a mesma data do saldo: "com data até a do saldo" (spec 8.6) inclui o próprio dia.
    [
      '2026-11-20',
      'O salário de 20/11 foi confirmado depois. Se ele entrou depois que você informou o saldo, atualize.',
    ],
    [null, 'Atualize para a conta ficar certa.'],
  ])('o texto do saldo de 20/11 com o último salário em %s', (last, text) => {
    expect(staleNoticeText(staleOn(last))).toBe(text)
  })
})

describe('os avisos escondidos no navegador', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('o X de hoje não vale amanhã, nem para outra conta', () => {
    dismissNotice('ana', 'salario', '2026-11-30')
    expect(dismissedKeys('ana', '2026-11-30')).toEqual(new Set(['salario']))
    expect(dismissedKeys('ana', '2026-12-01')).toEqual(new Set())
    expect(dismissedKeys('bia', '2026-11-30')).toEqual(new Set())
  })

  it('esconder num dia novo começa a lista de novo e não apaga a de outra conta do mesmo dia', () => {
    dismissNotice('ana', 'salario', '2026-11-30')
    dismissNotice('bia', 'standby:2', '2026-12-01')
    dismissNotice('ana', 'saldo:2026-11-20', '2026-12-01')
    expect(dismissedKeys('ana', '2026-12-01')).toEqual(new Set(['saldo:2026-11-20']))
    expect(dismissedKeys('bia', '2026-12-01')).toEqual(new Set(['standby:2']))
  })

  it('esconder hoje apaga as entradas de outros dias, de qualquer conta, e mantém as de hoje', () => {
    localStorage.setItem(
      NOTICES_KEY,
      JSON.stringify({
        ana: { day: '2026-11-29', keys: ['salario'] },
        bia: { day: '2026-11-28', keys: ['standby:2'] },
        caio: { day: '2026-11-30', keys: ['saldo:2026-11-20'] },
        lixo: 'nada',
      }),
    )
    dismissNotice('ana', 'standby:3', '2026-11-30')
    expect(JSON.parse(localStorage.getItem(NOTICES_KEY)!)).toEqual({
      ana: { day: '2026-11-30', keys: ['standby:3'] },
      caio: { day: '2026-11-30', keys: ['saldo:2026-11-20'] },
    })
  })

  it('esconder um "N pendências" tira o de outro número, e os outros avisos ficam', () => {
    dismissNotice('ana', 'pendencias:6', '2026-11-30')
    dismissNotice('ana', 'salario', '2026-11-30')
    dismissNotice('ana', 'pendencias:5', '2026-11-30')
    expect(dismissedKeys('ana', '2026-11-30')).toEqual(new Set(['salario', 'pendencias:5']))
  })

  it('dois X no mesmo dia guardam os dois avisos', () => {
    dismissNotice('ana', 'saldo:2026-11-20', '2026-11-30')
    dismissNotice('ana', 'salario', '2026-11-30')
    expect(dismissedKeys('ana', '2026-11-30')).toEqual(new Set(['saldo:2026-11-20', 'salario']))
  })

  it('lixo guardado ou localStorage que lança vale como nada escondido', () => {
    localStorage.setItem(NOTICES_KEY, '{nada')
    expect(dismissedKeys('ana', '2026-11-30')).toEqual(new Set())
    localStorage.setItem(NOTICES_KEY, JSON.stringify({ ana: { day: '2026-11-30', keys: 'salario' } }))
    expect(dismissedKeys('ana', '2026-11-30')).toEqual(new Set())
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(dismissedKeys('ana', '2026-11-30')).toEqual(new Set())
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('cheio')
    })
    expect(() => dismissNotice('ana', 'salario', '2026-11-30')).not.toThrow()
  })
})
