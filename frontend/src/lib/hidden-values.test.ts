import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HIDDEN_VALUES_STORAGE_KEY, areValuesHidden, setValuesHidden, subscribeHiddenValues } from './hidden-values'

beforeEach(() => {
  setValuesHidden(false)
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ocultar valores', () => {
  it('setValuesHidden grava no aparelho e avisa quem escuta', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeHiddenValues(listener)
    setValuesHidden(true)
    expect(areValuesHidden()).toBe(true)
    expect(localStorage.getItem(HIDDEN_VALUES_STORAGE_KEY)).toBe('1')
    expect(listener).toHaveBeenCalledTimes(1)
    setValuesHidden(false)
    expect(localStorage.getItem(HIDDEN_VALUES_STORAGE_KEY)).toBe('0')
    unsubscribe()
  })

  it('a escolha fica no aparelho e volta ao recarregar', async () => {
    setValuesHidden(true)
    vi.resetModules()
    const fresh = await import('./hidden-values')
    expect(fresh.areValuesHidden()).toBe(true)
  })

  it('com localStorage que lança erro, começa mostrando', async () => {
    localStorage.setItem(HIDDEN_VALUES_STORAGE_KEY, '1')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    vi.resetModules()
    const fresh = await import('./hidden-values')
    expect(fresh.areValuesHidden()).toBe(false)
  })

  it('quando outra aba fecha ou abre o olho, esta acompanha e avisa quem escuta', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeHiddenValues(listener)
    // A outra aba grava no aparelho; o navegador avisa as demais com o evento storage.
    localStorage.setItem(HIDDEN_VALUES_STORAGE_KEY, '1')
    window.dispatchEvent(new StorageEvent('storage', { key: HIDDEN_VALUES_STORAGE_KEY, newValue: '1' }))
    expect(areValuesHidden()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
    localStorage.setItem(HIDDEN_VALUES_STORAGE_KEY, '0')
    window.dispatchEvent(new StorageEvent('storage', { key: HIDDEN_VALUES_STORAGE_KEY, newValue: '0' }))
    expect(areValuesHidden()).toBe(false)
    window.dispatchEvent(new StorageEvent('storage', { key: 'outra-chave', newValue: '1' }))
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
  })

  it('o armazenamento limpo em outra aba volta a mostrar os valores', () => {
    setValuesHidden(true)
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(areValuesHidden()).toBe(false)
  })

  it('quando o aparelho não deixa gravar, a escolha vale nesta aba', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('cheio')
    })
    expect(() => setValuesHidden(true)).not.toThrow()
    expect(areValuesHidden()).toBe(true)
  })
})
