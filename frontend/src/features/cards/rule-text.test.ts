import { describe, expect, it } from 'vitest'

import { ruleText } from './rule-text'

const FIXED = { due_offset: 0, closing_gap: null, gap_from: null } as const

describe('ruleText', () => {
  it('fechamento em dia fixo', () => {
    expect(ruleText({ ...FIXED, due_day: 13, due_shift: 'next', closing_day: 6 })).toBe(
      'fecha dia 6 e vence dia 13 (ou no dia útil seguinte)',
    )
  })

  it('fechamento contado do vencimento de fato', () => {
    expect(
      ruleText({
        due_day: 12,
        due_offset: 0,
        due_shift: 'previous',
        closing_day: null,
        closing_gap: 7,
        gap_from: 'charge',
      }),
    ).toBe('fecha 7 dias antes do vencimento e vence dia 12 (ou no dia útil anterior)')
  })

  it('fechamento contado do dia do contrato', () => {
    expect(
      ruleText({
        due_day: 12,
        due_offset: 0,
        due_shift: 'next',
        closing_day: null,
        closing_gap: 7,
        gap_from: 'contract',
      }),
    ).toBe('fecha 7 dias antes do dia 12 e vence dia 12 (ou no dia útil seguinte)')
  })
})
