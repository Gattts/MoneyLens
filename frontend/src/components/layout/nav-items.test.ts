import { describe, expect, it } from 'vitest'

import { NAV_ITEMS, navLinkTarget, placementOf } from './nav-items'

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
    expect(navLinkTarget('/', '/faturas/7', '?mes=2026-10')).toEqual({ pathname: '/', search: '' })
  })

  it('não leva um mes= inválido', () => {
    expect(navLinkTarget('/', '/lancamentos', '?mes=abc')).toEqual({ pathname: '/', search: '' })
  })

  it('sem mês no endereço, vai sem nada', () => {
    expect(navLinkTarget('/', '/lancamentos', '')).toEqual({ pathname: '/', search: '' })
  })
})

describe('placementOf', () => {
  it.each([
    ['/', 'dock'],
    ['/lancamentos', 'dock'],
    ['/metas', 'dock-desktop'],
    ['/faturas', 'more'],
    ['/faturas/7', 'more'],
    ['/usuarios', 'more'],
    ['/lancamentosx', null],
    ['/nao-existe', null],
  ])('%s fica em %s', (pathname, placement) => {
    expect(placementOf(pathname)).toBe(placement)
  })
})

describe('NAV_ITEMS', () => {
  it('segue a ordem da barra e do Mais', () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      'Início',
      'Lançamentos',
      'Cartões',
      'Metas',
      'Fixas',
      'Importar',
      'Tetos',
      'Categorias',
      'Previsão',
      'Balanço anual',
      'Configurações',
      'Usuários',
    ])
  })
})
