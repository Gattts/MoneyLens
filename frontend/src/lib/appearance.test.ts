import { readFileSync } from 'node:fs'

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  applyAppearance,
  getAppearance,
  normalizeAppearance,
  setAppearance,
  startAppearance,
  subscribeAppearance,
  useAppearance,
} from './appearance'
import type { Palette, ThemeMode } from './types'

const root = document.documentElement

type Listener = (event: { matches: boolean }) => void

/** Um matchMedia de mentira para "(prefers-color-scheme: dark)", que dá para virar no meio do teste. */
function fakeDevice(dark: boolean) {
  const listeners = new Set<Listener>()
  const query = {
    matches: dark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  }
  vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList)
  return {
    turn(next: boolean) {
      query.matches = next
      listeners.forEach((listener) => listener({ matches: next }))
    },
  }
}

function resetRoot() {
  delete root.dataset.palette
  root.classList.remove('dark')
  root.style.colorScheme = ''
}

function rootState() {
  return { palette: root.dataset.palette, dark: root.classList.contains('dark'), scheme: root.style.colorScheme }
}

beforeEach(() => {
  localStorage.clear()
  resetRoot()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('normalizeAppearance', () => {
  it('cai no padrão com lixo ou valor desconhecido', () => {
    expect(normalizeAppearance(null)).toEqual(DEFAULT_APPEARANCE)
    expect(normalizeAppearance('lente')).toEqual(DEFAULT_APPEARANCE)
    expect(normalizeAppearance({ palette: 'oceano', theme_mode: 'escuro' })).toEqual({
      palette: 'cobre',
      theme_mode: 'escuro',
    })
    expect(normalizeAppearance({ palette: 'pb', theme_mode: 'noite' })).toEqual({ palette: 'pb', theme_mode: 'auto' })
  })

  it('fica só com a paleta e o modo, mesmo quando recebe o /me inteiro', () => {
    expect(normalizeAppearance({ username: 'ana', is_admin: true, palette: 'lente', theme_mode: 'claro' })).toEqual({
      palette: 'lente',
      theme_mode: 'claro',
    })
  })
})

describe('applyAppearance', () => {
  it('aplica paleta e modo no <html>', () => {
    applyAppearance({ palette: 'lente', theme_mode: 'escuro' }, false)
    expect(rootState()).toEqual({ palette: 'lente', dark: true, scheme: 'dark' })
    applyAppearance({ palette: 'lente', theme_mode: 'claro' }, true)
    expect(rootState()).toEqual({ palette: 'lente', dark: false, scheme: 'light' })
  })

  it('automático segue o aparelho', () => {
    applyAppearance({ palette: 'pb', theme_mode: 'auto' }, true)
    expect(root).toHaveClass('dark')
    applyAppearance({ palette: 'pb', theme_mode: 'auto' }, false)
    expect(root).not.toHaveClass('dark')
  })
})

describe('o store da aparência', () => {
  it('setAppearance grava a cópia do aparelho e avisa quem escuta', () => {
    fakeDevice(false)
    startAppearance()
    const listener = vi.fn()
    const unsubscribe = subscribeAppearance(listener)
    setAppearance({ palette: 'pb', theme_mode: 'escuro' })
    expect(JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? 'null')).toEqual({
      palette: 'pb',
      theme_mode: 'escuro',
    })
    expect(listener).toHaveBeenCalled()
    expect(getAppearance()).toEqual({ palette: 'pb', theme_mode: 'escuro' })
    expect(rootState()).toEqual({ palette: 'pb', dark: true, scheme: 'dark' })

    unsubscribe()
    listener.mockClear()
    setAppearance(DEFAULT_APPEARANCE)
    expect(listener).not.toHaveBeenCalled()
  })

  it('a cópia do aparelho guarda só a paleta e o modo', () => {
    setAppearance(normalizeAppearance({ username: 'ana', is_admin: true, palette: 'lente', theme_mode: 'claro' }))
    expect(localStorage.getItem(APPEARANCE_STORAGE_KEY)).toBe('{"palette":"lente","theme_mode":"claro"}')
  })

  it('quando o aparelho não deixa gravar, a aparência vale do mesmo jeito', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('cheio')
    })
    expect(() => setAppearance({ palette: 'lente', theme_mode: 'claro' })).not.toThrow()
    expect(rootState()).toEqual({ palette: 'lente', dark: false, scheme: 'light' })
  })

  it('startAppearance aplica a cópia do aparelho', () => {
    fakeDevice(false)
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ palette: 'lente', theme_mode: 'escuro' }))
    startAppearance()
    expect(rootState()).toEqual({ palette: 'lente', dark: true, scheme: 'dark' })
    expect(getAppearance()).toEqual({ palette: 'lente', theme_mode: 'escuro' })
  })

  it('com localStorage que lança erro, startAppearance usa o padrão sem quebrar', () => {
    fakeDevice(false)
    setAppearance({ palette: 'pb', theme_mode: 'escuro' })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(() => startAppearance()).not.toThrow()
    expect(rootState()).toEqual({ palette: 'cobre', dark: false, scheme: 'light' })
    expect(getAppearance()).toEqual(DEFAULT_APPEARANCE)
  })

  it('com lixo ou uma paleta de versão futura na cópia, startAppearance cai no padrão daquele campo', () => {
    fakeDevice(true)
    localStorage.setItem(APPEARANCE_STORAGE_KEY, '{quebrado')
    startAppearance()
    expect(getAppearance()).toEqual(DEFAULT_APPEARANCE)
    expect(rootState()).toEqual({ palette: 'cobre', dark: true, scheme: 'dark' })

    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ palette: 'aurora', theme_mode: 'claro' }))
    startAppearance()
    expect(getAppearance()).toEqual({ palette: 'cobre', theme_mode: 'claro' })
  })

  it('no automático, a troca do aparelho reaplica ao vivo; no Claro, não', () => {
    const device = fakeDevice(false)
    startAppearance()
    const listener = vi.fn()
    const unsubscribe = subscribeAppearance(listener)

    device.turn(true)
    expect(root).toHaveClass('dark')
    expect(listener).toHaveBeenCalledTimes(1)

    setAppearance({ palette: 'cobre', theme_mode: 'claro' })
    listener.mockClear()
    device.turn(false)
    device.turn(true)
    expect(root).not.toHaveClass('dark')
    expect(listener).not.toHaveBeenCalled()

    // De volta ao automático, vale o aparelho de agora (escuro).
    setAppearance({ palette: 'cobre', theme_mode: 'auto' })
    expect(root).toHaveClass('dark')
    unsubscribe()
  })

  it('quando outra aba grava a aparência, esta passa a mostrar a mesma (o próximo toque parte dela)', () => {
    fakeDevice(false)
    startAppearance()
    const listener = vi.fn()
    const unsubscribe = subscribeAppearance(listener)
    // A outra aba grava a cópia do aparelho; o navegador avisa as demais com o evento storage.
    const value = JSON.stringify({ palette: 'lente', theme_mode: 'escuro' })
    localStorage.setItem(APPEARANCE_STORAGE_KEY, value)
    window.dispatchEvent(new StorageEvent('storage', { key: APPEARANCE_STORAGE_KEY, newValue: value }))
    expect(getAppearance()).toEqual({ palette: 'lente', theme_mode: 'escuro' })
    expect(rootState()).toEqual({ palette: 'lente', dark: true, scheme: 'dark' })
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('o aviso de outra chave não mexe na aparência; o armazenamento limpo em outra aba volta ao padrão', () => {
    fakeDevice(false)
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ palette: 'pb', theme_mode: 'claro' }))
    startAppearance()
    const listener = vi.fn()
    const unsubscribe = subscribeAppearance(listener)
    window.dispatchEvent(new StorageEvent('storage', { key: 'outra-chave', newValue: 'x' }))
    expect(listener).not.toHaveBeenCalled()
    expect(getAppearance()).toEqual({ palette: 'pb', theme_mode: 'claro' })
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(getAppearance()).toEqual(DEFAULT_APPEARANCE)
    unsubscribe()
  })

  it('startAppearance outra vez não deixa a escuta de outras abas dobrada', () => {
    fakeDevice(false)
    startAppearance()
    startAppearance()
    const listener = vi.fn()
    const unsubscribe = subscribeAppearance(listener)
    const value = JSON.stringify({ palette: 'lente', theme_mode: 'claro' })
    localStorage.setItem(APPEARANCE_STORAGE_KEY, value)
    window.dispatchEvent(new StorageEvent('storage', { key: APPEARANCE_STORAGE_KEY, newValue: value }))
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('sem matchMedia, também acompanha as outras abas', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(() => {
      throw new Error('sem matchMedia')
    })
    startAppearance()
    const value = JSON.stringify({ palette: 'lente', theme_mode: 'claro' })
    localStorage.setItem(APPEARANCE_STORAGE_KEY, value)
    window.dispatchEvent(new StorageEvent('storage', { key: APPEARANCE_STORAGE_KEY, newValue: value }))
    expect(getAppearance()).toEqual({ palette: 'lente', theme_mode: 'claro' })
  })

  it('useAppearance devolve o mesmo objeto até a aparência mudar', () => {
    fakeDevice(true)
    startAppearance()
    const { result, rerender } = renderHook(() => useAppearance())
    const first = result.current
    expect(first).toEqual({ appearance: DEFAULT_APPEARANCE, dark: true })
    rerender()
    expect(result.current).toBe(first)

    act(() => setAppearance({ palette: 'pb', theme_mode: 'claro' }))
    expect(result.current).toEqual({ appearance: { palette: 'pb', theme_mode: 'claro' }, dark: false })
  })
})

describe('public/tema.js', () => {
  // O caminho vai numa variável: com o texto direto no new URL(...), o Vite troca o endereço pelo do servidor.
  const readProjectFile = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const runTema = () => {
    new Function(readProjectFile('../../public/tema.js'))()
  }

  const palettes: Palette[] = ['cobre', 'lente', 'pb']
  const modes: ThemeMode[] = ['claro', 'escuro', 'auto']
  type Case = { name: string; stored: string | null; throws?: boolean; dark: boolean }
  const matrix: Case[] = [
    ...palettes.flatMap((palette) =>
      modes.flatMap((theme_mode) =>
        [false, true].map((dark) => ({
          name: `${palette} ${theme_mode} com aparelho ${dark ? 'escuro' : 'claro'}`,
          stored: JSON.stringify({ palette, theme_mode }),
          dark,
        })),
      ),
    ),
    { name: 'sem cópia, aparelho escuro', stored: null, dark: true },
    { name: 'JSON inválido, aparelho claro', stored: '{quebrado', dark: false },
    { name: 'JSON inválido, aparelho escuro', stored: '{quebrado', dark: true },
    {
      name: 'paleta de versão futura',
      stored: JSON.stringify({ palette: 'aurora', theme_mode: 'escuro' }),
      dark: false,
    },
    {
      name: 'modo de versão futura, aparelho escuro',
      stored: JSON.stringify({ palette: 'pb', theme_mode: 'agendado' }),
      dark: true,
    },
    { name: 'localStorage que lança, aparelho claro', stored: null, throws: true, dark: false },
    { name: 'localStorage que lança, aparelho escuro', stored: null, throws: true, dark: true },
  ]

  it.each(matrix)('faz o mesmo que applyAppearance: $name', ({ stored, throws, dark }) => {
    fakeDevice(dark)
    if (stored !== null) localStorage.setItem(APPEARANCE_STORAGE_KEY, stored)
    if (throws)
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('bloqueado')
      })

    runTema()
    const fromScript = rootState()

    resetRoot()
    let expected = DEFAULT_APPEARANCE
    if (stored !== null && !throws) {
      try {
        expected = normalizeAppearance(JSON.parse(stored))
      } catch {
        expected = DEFAULT_APPEARANCE
      }
    }
    applyAppearance(expected, dark)
    expect(fromScript).toEqual(rootState())
  })

  it('com o localStorage indisponível (o próprio acesso lança), cai em Cobre + Automático sem quebrar', () => {
    fakeDevice(true)
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError')
    })
    expect(runTema).not.toThrow()
    expect(rootState()).toEqual({ palette: 'cobre', dark: true, scheme: 'dark' })
  })

  it('não quebra a página quando o aparelho não tem matchMedia', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(() => {
      throw new Error('sem matchMedia')
    })
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ palette: 'pb', theme_mode: 'auto' }))
    expect(runTema).not.toThrow()
    expect(rootState()).toEqual({ palette: 'pb', dark: false, scheme: 'light' })
  })
})
