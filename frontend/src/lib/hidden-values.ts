import { useSyncExternalStore } from 'react'

/**
 * O olho: esconde os valores na tela deste aparelho (a escolha não vai para a conta). Formulários continuam com o
 * valor real (formatCentsVisible), porque ninguém digita um valor sem ver o que digitou.
 */
export const HIDDEN_VALUES_STORAGE_KEY = 'moneylens:ocultar-valores'
export const MASKED_AMOUNT = 'R$ •••••'

function readDeviceChoice(): boolean {
  try {
    return localStorage.getItem(HIDDEN_VALUES_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

let hidden = readDeviceChoice()
const listeners = new Set<() => void>()

export function areValuesHidden(): boolean {
  return hidden
}

export function setValuesHidden(next: boolean): void {
  hidden = next
  try {
    localStorage.setItem(HIDDEN_VALUES_STORAGE_KEY, next ? '1' : '0')
  } catch {
    // Sem espaço ou sem permissão: a escolha vale nesta aba.
  }
  listeners.forEach((listener) => listener())
}

// O olho vale para o aparelho inteiro: quando outra aba o fecha ou abre, o navegador avisa as demais com o evento
// storage (que não chega a quem gravou). Sem chave (key null), outra aba limpou o armazenamento.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== HIDDEN_VALUES_STORAGE_KEY && event.key !== null) return
    const next = readDeviceChoice()
    if (next === hidden) return
    hidden = next
    listeners.forEach((listener) => listener())
  })
}

export function subscribeHiddenValues(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useValuesHidden(): boolean {
  return useSyncExternalStore(subscribeHiddenValues, areValuesHidden)
}
