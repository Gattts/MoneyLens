import {
  CalendarRangeIcon,
  CreditCardIcon,
  FileTextIcon,
  GaugeIcon,
  LayoutDashboardIcon,
  ReceiptTextIcon,
  RepeatIcon,
  TagsIcon,
  TrendingUpIcon,
} from 'lucide-react'
import { describe, expect, it } from 'vitest'

import {
  activeDockItem,
  DOCK_ITEMS,
  FINANCE_TABS,
  financeTabFor,
  isFinancePath,
  navLinkTarget,
  PAGES_WITH_MONTH,
} from './nav-items'

describe('navLinkTarget', () => {
  it('leva só o mes= entre páginas com mês', () => {
    expect(navLinkTarget('/tetos', '/lancamentos', '?mes=2026-10&x=1')).toEqual({
      pathname: '/tetos',
      search: '?mes=2026-10',
    })
  })

  it('não leva o mês para uma página sem mês', () => {
    expect(navLinkTarget('/fixas', '/lancamentos', '?mes=2026-10')).toEqual({ pathname: '/fixas', search: '' })
  })

  it('não leva um mes= de uma página que não tem mês', () => {
    expect(navLinkTarget('/financas', '/faturas/7', '?mes=2026-10')).toEqual({ pathname: '/financas', search: '' })
  })

  it('não leva um mes= inválido', () => {
    expect(navLinkTarget('/financas', '/lancamentos', '?mes=abc')).toEqual({ pathname: '/financas', search: '' })
  })

  it('sem mês no endereço, vai sem nada', () => {
    expect(navLinkTarget('/financas', '/lancamentos', '')).toEqual({ pathname: '/financas', search: '' })
  })

  it('o mês vai entre as páginas com mês, e não vai para a Hoje', () => {
    expect(navLinkTarget('/tetos', '/financas', '?mes=2026-10')).toEqual({ pathname: '/tetos', search: '?mes=2026-10' })
    expect(navLinkTarget('/', '/financas', '?mes=2026-10')).toEqual({ pathname: '/', search: '' })
    expect(navLinkTarget('/financas', '/', '?mes=2026-10')).toEqual({ pathname: '/financas', search: '' })
  })
})

describe('activeDockItem', () => {
  it.each([
    ['/', '/'],
    ['/financas', '/financas'],
    ['/lancamentos', '/financas'],
    ['/faturas/7', '/financas'],
    ['/categorias', '/financas'],
    ['/metas', '/metas'],
    ['/configuracoes', null],
    ['/usuarios', null],
    ['/xyz', null],
    ['/lancamentosx', null],
  ])('em %s acende %s', (path, item) => expect(activeDockItem(path)).toBe(item))
})

describe('DOCK_ITEMS', () => {
  it('a barra tem Hoje, Finanças e Metas, nessa ordem', () =>
    expect(DOCK_ITEMS.map((item) => item.label)).toEqual(['Hoje', 'Finanças', 'Metas']))

  it('cada item leva ao seu endereço', () =>
    expect(DOCK_ITEMS.map((item) => item.to)).toEqual(['/', '/financas', '/metas']))
})

describe('FINANCE_TABS', () => {
  it('as abas de Finanças, nessa ordem', () =>
    expect(FINANCE_TABS.map((tab) => tab.label)).toEqual([
      'Resumo',
      'Lançamentos',
      'Cartões',
      'Fixas',
      'Previsão',
      'Tetos',
      'Anual',
      'Importar',
      'Categorias',
    ]))

  it('cada aba leva ao seu endereço', () =>
    expect(FINANCE_TABS.map((tab) => tab.to)).toEqual([
      '/financas',
      '/lancamentos',
      '/cartoes',
      '/fixas',
      '/previsao',
      '/tetos',
      '/anual',
      '/faturas',
      '/categorias',
    ]))

  // Fixas e Importar usam os ícones dos atalhos Fixa e Fatura da lente.
  it('cada aba de Finanças tem o seu ícone', () =>
    expect(FINANCE_TABS.map((tab) => tab.icon)).toEqual([
      LayoutDashboardIcon,
      ReceiptTextIcon,
      CreditCardIcon,
      RepeatIcon,
      TrendingUpIcon,
      GaugeIcon,
      CalendarRangeIcon,
      FileTextIcon,
      TagsIcon,
    ]))
})

describe('financeTabFor', () => {
  it('/faturas/7 acende Importar', () => expect(financeTabFor('/faturas/7')).toBe('/faturas'))

  it('qualquer importação aberta acende Importar', () => expect(financeTabFor('/faturas/123')).toBe('/faturas'))

  it.each([
    ['/financas', '/financas'],
    ['/faturas', '/faturas'],
    ['/anual', '/anual'],
    ['/', null],
    ['/metas', null],
    ['/configuracoes', null],
    ['/lancamentosx', null],
    ['/financas/7', null],
  ])('em %s acende %s', (path, tab) => expect(financeTabFor(path)).toBe(tab))
})

describe('isFinancePath', () => {
  it.each([
    ['/financas', true],
    ['/lancamentos', true],
    ['/faturas/7', true],
    ['/categorias', true],
    ['/', false],
    ['/metas', false],
    ['/usuarios', false],
  ])('%s é de Finanças: %s', (path, finance) => expect(isFinancePath(path)).toBe(finance))
})

describe('PAGES_WITH_MONTH', () => {
  it('as páginas com mês são Resumo, Lançamentos e Tetos', () =>
    expect([...PAGES_WITH_MONTH].sort()).toEqual(['/financas', '/lancamentos', '/tetos']))
})
