import { afterEach, describe, expect, it } from 'vitest'

import { setValuesHidden } from './hidden-values'
import { centsToInput, entryTone, formatAxisValue, formatCents, formatCentsVisible, parseMoneyToCents } from './money'

describe('parseMoneyToCents', () => {
  it.each([
    ['1.234,56', 123456],
    ['1234,56', 123456],
    ['1234.56', 123456],
    ['12,5', 1250],
    ['0,99', 99],
    ['1.234', 123400], // ponto seguido de 3 dígitos é milhar, como se escreve no Brasil
    ['1.23', 123],
    ['1.234.567,00', 123456700],
    ['R$ 1.234,56', 123456],
    ['  100  ', 10000],
    ['0', 0],
  ])('converte %j em %d centavos', (input, expected) => {
    expect(parseMoneyToCents(input)).toBe(expected)
  })

  it.each(['', '   ', 'abc', '-5', '12,345', '1.2345', '1,2,3', ',50', '1e5', '10 reais', '9999999999999999999'])(
    'recusa %j',
    (input) => {
      expect(parseMoneyToCents(input)).toBeNull()
    },
  )
})

describe('formatCents', () => {
  it('formata em reais com separadores brasileiros', () => {
    expect(formatCents(123456).replace(/\s/g, ' ')).toBe('R$ 1.234,56')
    expect(formatCents(-5000).replace(/\s/g, ' ')).toBe('-R$ 50,00')
    expect(formatCents(0).replace(/\s/g, ' ')).toBe('R$ 0,00')
  })
})

describe('centsToInput', () => {
  it('gera o texto editável que o parser lê de volta', () => {
    expect(centsToInput(123456)).toBe('1.234,56')
    expect(parseMoneyToCents(centsToInput(123456))).toBe(123456)
    expect(centsToInput(5)).toBe('0,05')
  })
})

describe('com os valores escondidos', () => {
  afterEach(() => setValuesHidden(false))

  it('formatCents mascara com os valores escondidos; formatCentsVisible não', () => {
    setValuesHidden(true)
    expect(formatCents(123456)).toBe('R$ •••••')
    expect(formatCentsVisible(123456).replace(/\s/g, ' ')).toBe('R$ 1.234,56')
  })

  it('o eixo do gráfico anual também esconde', () => {
    expect(formatAxisValue(123456).replace(/\s/g, ' ')).toBe('123,5 mil')
    setValuesHidden(true)
    expect(formatAxisValue(123456)).toBe('•••')
  })
})

describe('entryTone', () => {
  it('a entrada sobe, a saída desce e o que vai para a Poupança fica na cor do grupo, sem seta', () => {
    expect(entryTone({ kind: 'income', bucket: null })).toBe('income')
    expect(entryTone({ kind: 'expense', bucket: 'needs' })).toBe('expense')
    expect(entryTone({ kind: 'expense', bucket: 'wants' })).toBe('expense')
    expect(entryTone({ kind: 'expense', bucket: null })).toBe('expense')
    expect(entryTone({ kind: 'expense', bucket: 'savings' })).toBe('savings')
  })
})
