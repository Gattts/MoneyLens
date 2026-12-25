import { useSyncExternalStore } from 'react'

import type { Palette, ThemeMode } from './types'

/**
 * A aparência da pessoa: paleta e modo. A conta guarda a escolha; o aparelho guarda uma cópia, lida pelo
 * public/tema.js antes da primeira pintura. Qualquer mudança na conta passa por aqui para as duas baterem.
 * O public/tema.js repete a conta de normalizeAppearance, isDarkMode e applyAppearance: mudou aqui, muda lá.
 */
export interface Appearance {
  palette: Palette
  theme_mode: ThemeMode
}

export const DEFAULT_APPEARANCE: Appearance = { palette: 'cobre', theme_mode: 'auto' }
export const APPEARANCE_STORAGE_KEY = 'moneylens:aparencia'

const PALETTES: readonly Palette[] = ['cobre', 'lente', 'pb']
const THEME_MODES: readonly ThemeMode[] = ['claro', 'escuro', 'auto']
const DARK_QUERY = '(prefers-color-scheme: dark)'

/** Confere campo por campo: o que esta versão não conhece vira o padrão daquele campo. */
export function normalizeAppearance(value: unknown): Appearance {
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const palette = PALETTES.find((known) => known === record.palette) ?? DEFAULT_APPEARANCE.palette
  const theme_mode = THEME_MODES.find((known) => known === record.theme_mode) ?? DEFAULT_APPEARANCE.theme_mode
  return { palette, theme_mode }
}

export function isDarkMode(mode: ThemeMode, prefersDark: boolean): boolean {
  return mode === 'escuro' || (mode === 'auto' && prefersDark)
}

export function applyAppearance(appearance: Appearance, prefersDark: boolean): void {
  const root = document.documentElement
  const dark = isDarkMode(appearance.theme_mode, prefersDark)
  root.dataset.palette = appearance.palette
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
}

type Snapshot = { appearance: Appearance; dark: boolean }

let prefersDark = false
let snapshot: Snapshot = { appearance: DEFAULT_APPEARANCE, dark: false }
let stopWatchingDevice: (() => void) | null = null
const listeners = new Set<() => void>()

/** Aplica no <html>, troca o snapshot e avisa quem escuta. */
function publish(appearance: Appearance) {
  applyAppearance(appearance, prefersDark)
  snapshot = { appearance, dark: isDarkMode(appearance.theme_mode, prefersDark) }
  listeners.forEach((listener) => listener())
}

function readDeviceCopy(): Appearance {
  try {
    const saved = localStorage.getItem(APPEARANCE_STORAGE_KEY)
    return saved === null ? DEFAULT_APPEARANCE : normalizeAppearance(JSON.parse(saved))
  } catch {
    return DEFAULT_APPEARANCE
  }
}

function darkQuery(): MediaQueryList | null {
  try {
    return window.matchMedia(DARK_QUERY)
  } catch {
    return null
  }
}

export function getAppearance(): Appearance {
  return snapshot.appearance
}

export function setAppearance(next: Appearance): void {
  const appearance = normalizeAppearance(next)
  publish(appearance)
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance))
  } catch {
    // Sem espaço ou sem permissão: a aparência vale nesta aba e a conta continua com a escolha.
  }
}

export function subscribeAppearance(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Lê a cópia do aparelho, aplica e passa a acompanhar o claro/escuro do aparelho (vale no Automático) e as outras
 * abas: quando uma grava a aparência, o navegador avisa as demais (o evento storage não chega a quem gravou), que
 * passam a mostrar a mesma. Assim o próximo toque de uma aba antiga parte da escolha nova e não devolve a velha à conta.
 */
export function startAppearance(): void {
  stopWatchingDevice?.()
  const query = darkQuery()
  prefersDark = query?.matches ?? false
  publish(readDeviceCopy())
  const onChange = (event: { matches: boolean }) => {
    prefersDark = event.matches
    if (snapshot.appearance.theme_mode === 'auto') publish(snapshot.appearance)
  }
  // Sem chave (key null), outra aba limpou o armazenamento.
  const onStorage = (event: StorageEvent) => {
    if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) publish(readDeviceCopy())
  }
  query?.addEventListener('change', onChange)
  window.addEventListener('storage', onStorage)
  stopWatchingDevice = () => {
    query?.removeEventListener('change', onChange)
    window.removeEventListener('storage', onStorage)
  }
}

const getSnapshot = () => snapshot

export function useAppearance(): Snapshot {
  return useSyncExternalStore(subscribeAppearance, getSnapshot)
}
