import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { todayIso } from '@/lib/dates'
import type { TransactionDraft } from '@/lib/types'

import { MAX_PHRASE, useQuickEntry } from './useQuickEntry'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, transactions: { ...original.api.transactions, parse: vi.fn() } } }
})

const base: TransactionDraft = {
  description: 'Almoço',
  kind: 'expense',
  amount_cents: 3200,
  installments: 1,
  date: '2026-12-29',
  payment_method: 'credit_card',
  card_id: 1,
  category_id: 10,
}

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

describe('useQuickEntry', () => {
  beforeEach(() => {
    vi.mocked(api.transactions.parse).mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it('manda a frase com a data de hoje e mostra a leitura', async () => {
    vi.mocked(api.transactions.parse).mockResolvedValue(base)
    const { result } = renderHook(() => useQuickEntry())
    act(() => result.current.setText('gastei 32 no almoço'))
    await act(async () => result.current.submit())
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: 'gastei 32 no almoço', today: todayIso() })
    expect(result.current.reading).toEqual(base)
    expect(result.current.status).toBe('idle')
  })

  it('não manda frase vazia nem a mesma frase duas vezes enquanto lê', () => {
    vi.mocked(api.transactions.parse).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useQuickEntry())
    act(() => result.current.submit('   '))
    act(() => {
      result.current.submit('almoço 32')
      result.current.submit('almoço 32')
    })
    expect(api.transactions.parse).toHaveBeenCalledTimes(1)
    expect(result.current.status).toBe('reading')
  })

  it('a resposta atrasada de uma frase antiga não troca o card da frase nova', async () => {
    const first = deferred<TransactionDraft>()
    const second = deferred<TransactionDraft>()
    vi.mocked(api.transactions.parse).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useQuickEntry())
    act(() => result.current.submit('almoço 32'))
    act(() => result.current.submit('almoço 35'))
    await act(async () => second.resolve({ ...base, amount_cents: 3500 }))
    await act(async () => first.resolve({ ...base, amount_cents: 3200 }))
    expect(result.current.reading?.amount_cents).toBe(3500)
    expect(result.current.text).toBe('almoço 35')
  })

  it('a falha atrasada de uma frase antiga não vira erro em cima do card da frase nova', async () => {
    const first = deferred<TransactionDraft>()
    const second = deferred<TransactionDraft>()
    vi.mocked(api.transactions.parse).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useQuickEntry())
    act(() => result.current.submit('almoço 32'))
    act(() => result.current.submit('almoço 35'))
    await act(async () => second.resolve({ ...base, amount_cents: 3500 }))
    await act(async () => first.reject(new Error('rede')))
    expect(result.current.status).toBe('idle')
    expect(result.current.reading?.amount_cents).toBe(3500)
  })

  it('uma frase nova tira o card da anterior na hora, antes de a leitura chegar', async () => {
    vi.mocked(api.transactions.parse)
      .mockResolvedValueOnce(base)
      .mockReturnValueOnce(new Promise(() => {}))
    const { result } = renderHook(() => useQuickEntry())
    await act(async () => result.current.submit('almoço 32'))
    expect(result.current.reading).toEqual(base)
    // O card antigo, com o "Salvar", não pode ficar na tela enquanto a frase do campo já é outra.
    act(() => result.current.submit('almoço 35'))
    expect(result.current.reading).toBeNull()
    expect(result.current.status).toBe('reading')
  })

  it('manda a data do aparelho na hora do envio', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-29T23:59:50'))
    vi.mocked(api.transactions.parse).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useQuickEntry())
    vi.setSystemTime(new Date('2026-12-30T00:00:10'))
    act(() => result.current.submit('almoço 32'))
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: 'almoço 32', today: '2026-12-30' })
  })

  it('corta a frase em 200 letras e a mostra no campo', () => {
    vi.mocked(api.transactions.parse).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useQuickEntry())
    act(() => result.current.submit('a'.repeat(250)))
    expect(MAX_PHRASE).toBe(200)
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: 'a'.repeat(200), today: todayIso() })
    expect(result.current.text).toBe('a'.repeat(200))
  })

  it('o corte não parte um emoji ao meio', () => {
    vi.mocked(api.transactions.parse).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useQuickEntry())
    act(() => result.current.submit(`${'a'.repeat(199)}🍕🍕`))
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: `${'a'.repeat(199)}🍕`, today: todayIso() })
  })

  it('a falha deixa a frase, e o Tentar de novo manda outra vez', async () => {
    vi.mocked(api.transactions.parse).mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(base)
    const { result } = renderHook(() => useQuickEntry())
    await act(async () => result.current.submit('almoço 32'))
    expect(result.current.status).toBe('failed')
    expect(result.current.text).toBe('almoço 32')
    await act(async () => result.current.retry())
    expect(api.transactions.parse).toHaveBeenLastCalledWith({ text: 'almoço 32', today: todayIso() })
    expect(result.current.reading).toEqual(base)
    expect(result.current.status).toBe('idle')
  })

  it('dismiss fecha o card e mantém a frase; clear limpa as duas coisas', async () => {
    vi.mocked(api.transactions.parse).mockResolvedValue(base)
    const { result } = renderHook(() => useQuickEntry())
    await act(async () => result.current.submit('almoço 32'))
    const first = result.current.readingId
    act(() => result.current.dismiss())
    expect(result.current.reading).toBeNull()
    expect(result.current.text).toBe('almoço 32')

    // Mandar de novo é uma leitura nova: o card nasce outro, sem as correções do anterior.
    await act(async () => result.current.submit())
    expect(result.current.reading).toEqual(base)
    expect(result.current.readingId).not.toBe(first)
    act(() => result.current.clear())
    expect(result.current.reading).toBeNull()
    expect(result.current.text).toBe('')
  })

  it('fechar enquanto lê descarta a resposta', async () => {
    const answer = deferred<TransactionDraft>()
    vi.mocked(api.transactions.parse).mockReturnValue(answer.promise)
    const { result } = renderHook(() => useQuickEntry())
    act(() => result.current.submit('almoço 32'))
    act(() => result.current.dismiss())
    expect(result.current.status).toBe('idle')
    await act(async () => answer.resolve(base))
    expect(result.current.reading).toBeNull()
  })
})
