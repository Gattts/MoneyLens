import { describe, expect, it } from 'vitest'

import { firstName, formatTodayLine, greetingFor, greetingLine } from './greeting'

const at = (time: string) => new Date(`2026-12-26T${time}`)

describe('greetingFor', () => {
  it.each([
    ['04:59', 'Boa noite'],
    ['05:00', 'Bom dia'],
    ['11:59', 'Bom dia'],
    ['12:00', 'Boa tarde'],
    ['17:59', 'Boa tarde'],
    ['18:00', 'Boa noite'],
    ['00:00', 'Boa noite'],
  ])('às %s a saudação é %s', (time, expected) => expect(greetingFor(at(time))).toBe(expected))
})

describe('firstName', () => {
  it.each([
    ['joao.silva', 'Joao.silva'],
    ['ana', 'Ana'],
    ['  maria  ', 'Maria'],
    ['João Paulo', 'João'],
    // Só a inicial muda: o resto fica como a pessoa escreveu.
    ['mariaClara', 'MariaClara'],
    ['', ''],
  ])('o nome de %j é %j', (username, expected) => expect(firstName(username)).toBe(expected))
})

describe('greetingLine', () => {
  it('a saudação leva o nome depois da vírgula, e sem nome fica sem vírgula', () => {
    expect(greetingLine(at('14:25'), 'teste')).toBe('Boa tarde, Teste')
    expect(greetingLine(at('14:25'), '')).toBe('Boa tarde')
  })
})

describe('formatTodayLine', () => {
  it('a data sai com o dia da semana em maiúscula e a hora de 24h', () => {
    expect(formatTodayLine(at('14:25'))).toBe('Sábado, 26 de dezembro · 14:25')
    expect(formatTodayLine(new Date('2027-01-04T09:05'))).toBe('Segunda-feira, 4 de janeiro · 09:05')
  })
})
