import { describe, expect, it, vi } from 'vitest'

import {
  addMonths,
  currentMonth,
  formatDate,
  formatMonthAbbr,
  formatMonthInput,
  formatMonthLabel,
  formatMonthName,
  formatMonthShort,
  formatWeekdayDayMonth,
  monthOf,
  parseMonthInput,
  todayIso,
} from './dates'

describe('meses', () => {
  it('usa a data local, não UTC (às 23h30 no Brasil ainda é o mesmo dia)', () => {
    const lateNight = new Date(2026, 9, 31, 23, 30)
    expect(todayIso(lateNight)).toBe('2026-10-31')
    expect(currentMonth(lateNight)).toBe('2026-10')
  })

  it.each([
    ['2026-10', 1, '2026-11'],
    ['2026-12', 1, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-03', -14, '2025-01'],
  ])('addMonths(%s, %d) = %s', (month, count, expected) => {
    expect(addMonths(month, count)).toBe(expected)
  })

  it('extrai o mês de uma data ISO', () => {
    expect(monthOf('2026-10-27')).toBe('2026-10')
  })
})

describe('formatação', () => {
  it('formata datas no padrão brasileiro sem deslocar o dia pelo fuso', () => {
    expect(formatDate('2026-10-01')).toBe('01/10/2026')
  })

  it('escreve o dia da semana, o dia e o mês, com a primeira letra maiúscula e sem deslocar pelo fuso', () => {
    expect(formatWeekdayDayMonth('2026-12-14')).toBe('Segunda-feira, 14 de dezembro')
    expect(formatWeekdayDayMonth('2026-12-30')).toBe('Quarta-feira, 30 de dezembro')
    expect(formatWeekdayDayMonth('2026-02-01')).toBe('Domingo, 1 de fevereiro')
  })

  // O CI roda em UTC, onde o formato sem `timeZone: 'UTC'` também acertaria: aqui o fuso é o do Brasil, onde a
  // meia-noite UTC ainda é o dia anterior. O módulo é importado de novo para o formato nascer já nesse fuso.
  it('o título do dia não volta um dia no fuso de São Paulo', async () => {
    vi.stubEnv('TZ', 'America/Sao_Paulo')
    try {
      vi.resetModules()
      const fresh = await import('./dates')
      expect(fresh.formatWeekdayDayMonth('2026-12-14')).toBe('Segunda-feira, 14 de dezembro')
    } finally {
      vi.unstubAllEnvs()
      vi.resetModules()
    }
  })

  it('escreve o mês por extenso', () => {
    expect(formatMonthLabel('2026-03')).toBe('março de 2026')
  })

  it.each([
    ['07/2027', '2027-07'],
    ['7/2027', '2027-07'],
    [' 12/2026 ', '2026-12'],
    ['072027', '2027-07'], // teclado numérico do celular não tem barra
    ['2027-07', '2027-07'],
    ['13/2027', null],
    ['00/2027', null],
    ['07/27', null],
    ['07/1999', null],
    ['julho', null],
    ['', null],
  ])('parseMonthInput(%j) = %j', (typed, expected) => {
    expect(parseMonthInput(typed)).toBe(expected)
  })

  it('formatMonthInput mostra o mês como se escreve no Brasil', () => {
    expect(formatMonthInput('2027-07')).toBe('07/2027')
  })

  it('abrevia o mês com ponto final, aceitando mês ou data; maio, que já é curto, vai inteiro', () => {
    expect(formatMonthAbbr('2026-12')).toBe('dez.')
    expect(formatMonthAbbr('2026-10-27')).toBe('out.')
    expect(formatMonthAbbr('2026-05')).toBe('maio')
  })

  it('mês e ano curtos, com barra e sem ponto, aceitando mês ou data', () => {
    expect(formatMonthShort('2026-10')).toBe('out/2026')
    expect(formatMonthShort('2027-06-30')).toBe('jun/2027')
  })
})

describe('formatMonthName', () => {
  it('só o nome no mesmo ano, com o ano em outro', () => {
    expect(formatMonthName('2026-12', '2026-12')).toBe('dezembro')
    expect(formatMonthName('2026-03', '2026-12')).toBe('março')
    expect(formatMonthName('2025-12', '2026-12')).toBe('dezembro de 2025')
    expect(formatMonthName('2027-01', '2026-12')).toBe('janeiro de 2027')
  })
})
