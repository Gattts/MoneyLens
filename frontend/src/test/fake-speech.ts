import { afterEach, beforeEach, vi } from 'vitest'

import type { Speech } from '@/features/quick-entry/useSpeech'

type Handler<T = void> = ((event: T) => void) | null

interface ResultEvent {
  resultIndex: number
  results: (Array<{ transcript: string }> & { isFinal: boolean })[]
}

/**
 * O reconhecimento de voz do navegador, de mentira: os testes mandam os eventos (`emitStart`, `emitResult`...) na
 * ordem em que o Chrome manda.
 */
export class FakeRecognition {
  static instances: FakeRecognition[] = []
  /** Quantos dos próximos `start()` o navegador recusa (como sem um gesto da pessoa). */
  static failStarts = 0

  lang = ''
  interimResults = false
  continuous = true
  maxAlternatives = 0
  onstart: Handler = null
  onresult: Handler<ResultEvent> = null
  onerror: Handler<{ error: string }> = null
  onend: Handler = null
  start = vi.fn(() => {
    if (FakeRecognition.failStarts > 0) {
      FakeRecognition.failStarts--
      throw new DOMException('', 'NotAllowedError')
    }
  })
  stop = vi.fn()
  abort = vi.fn()

  constructor() {
    FakeRecognition.instances.push(this)
  }

  emitStart() {
    this.onstart?.()
  }

  emitResult(text: string, isFinal: boolean) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] })
  }

  emitEnd() {
    this.onend?.()
  }

  /** Como o navegador: o erro e, logo depois, o fim. */
  emitError(code: string) {
    this.onerror?.({ error: code })
    this.onend?.()
  }
}

/**
 * Põe o reconhecimento falso no `window` antes de cada teste do bloco em que é chamado e tira depois. Devolve a
 * classe, para os testes acharem a escuta (`FakeRecognition.instances.at(-1)`).
 */
export function installFakeSpeech(): typeof FakeRecognition {
  beforeEach(() => {
    FakeRecognition.instances = []
    FakeRecognition.failStarts = 0
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, writable: true, value: FakeRecognition })
  })
  afterEach(() => {
    Reflect.deleteProperty(window, 'SpeechRecognition')
  })
  return FakeRecognition
}

/** O estado da voz para os testes do campo e do aviso, com cada ação simulada. */
export function speechState(changes: Partial<Speech> = {}): Speech {
  return {
    supported: true,
    listening: false,
    partial: '',
    error: null,
    hint: null,
    noticeOpen: false,
    start: vi.fn(),
    stop: vi.fn(),
    cancel: vi.fn(),
    release: vi.fn(),
    acceptNotice: vi.fn(),
    dismissNotice: vi.fn(),
    clearMessages: vi.fn(),
    ...changes,
  }
}
