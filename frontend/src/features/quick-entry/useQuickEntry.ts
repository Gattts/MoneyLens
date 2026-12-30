import { useRef, useState } from 'react'

import { api } from '@/lib/api'
import { todayIso } from '@/lib/dates'
import type { TransactionDraft } from '@/lib/types'

import { takeReadingHint } from './reading-hint'

/** O limite do servidor, contado como ele conta (cada emoji vale uma letra). */
export const MAX_PHRASE = 200

export type QuickEntryStatus = 'idle' | 'reading' | 'failed'

export interface QuickEntry {
  text: string
  setText: (text: string) => void
  status: QuickEntryStatus
  reading: TransactionDraft | null
  /** Muda a cada leitura nova: é a `key` do card, que nasce sem as correções do anterior. */
  readingId: number
  /** A leitura na tela é uma das primeiras da conta: o card mostra a dica de tocar num pedaço. */
  hint: boolean
  /** Manda a frase dada (a da voz) ou a do campo. */
  submit: (text?: string) => void
  /** Manda de novo a última frase que falhou. */
  retry: () => void
  /** Fecha o card (e esquece uma leitura em andamento), com a frase no campo. */
  dismiss: () => void
  /** Limpa a frase e fecha o card. */
  clear: () => void
  /** O card da leitura `id` começou (true) ou terminou (false) de gravar. */
  setSaving: (id: number, saving: boolean) => void
  /** O card na tela está gravando: o Esc do campo e o da gaveta não o fecham. Um card novo não herda a trava. */
  saving: boolean
  /**
   * O "Salvar" do card da leitura `id` gravou. Se aquele card ainda está na tela, ele fecha, e a resposta é `true`. O
   * campo só é limpo se ainda tiver a frase daquela leitura: uma frase nova, escrita ou mandada, fica como está.
   */
  saved: (id: number) => boolean
}

/**
 * A frase de lançar: o que está no campo, a leitura do servidor e o estado do pedido. A `account` conta as primeiras
 * leituras, as da dica.
 */
export function useQuickEntry(account: string): QuickEntry {
  const [text, setText] = useState('')
  const [status, setStatus] = useState<QuickEntryStatus>('idle')
  const [reading, setReading] = useState<TransactionDraft | null>(null)
  const [readingId, setReadingId] = useState(0)
  const [hint, setHint] = useState(false)
  /** O número do último pedido: a resposta de um pedido anterior que chega depois é descartada. */
  const lastRequest = useRef(0)
  /** A frase em leitura agora, para não mandar a mesma duas vezes. */
  const inFlight = useRef<string | null>(null)
  /** A frase que falhou por último, para o "Tentar de novo". */
  const lastFailed = useRef<string | null>(null)
  const [savingId, setSavingId] = useState<number | null>(null)
  /** O número da leitura na tela; sem card, `null`. */
  const shown = useRef<number | null>(null)
  /** As leituras que estão gravando: a da tela pode sair (uma frase nova, a gaveta fechada) no meio da gravação. */
  const savingIds = useRef(new Set<number>())
  /** A frase de cada leitura que ainda pode gravar: a da tela e as que estão gravando. */
  const phraseOf = useRef(new Map<number, string>())
  const nextId = useRef(0)

  /** A leitura da tela sai dela: a frase só continua guardada se o card estiver gravando. */
  function leave() {
    const id = shown.current
    shown.current = null
    if (id !== null && !savingIds.current.has(id)) phraseOf.current.delete(id)
  }

  function send(given: string) {
    // Corta por letra, e não por unidade do JavaScript: assim um emoji no limite não fica partido ao meio.
    const phrase = Array.from(given).slice(0, MAX_PHRASE).join('')
    if (!phrase.trim() || phrase === inFlight.current) return
    const request = ++lastRequest.current
    inFlight.current = phrase
    leave()
    setText(phrase)
    setReading(null)
    setStatus('reading')
    // A data vai na hora do envio: com a tela aberta na virada da meia-noite, vale o dia novo.
    api.transactions.parse({ text: phrase, today: todayIso() }).then(
      (draft) => {
        if (request !== lastRequest.current) return
        inFlight.current = null
        lastFailed.current = null
        const id = ++nextId.current
        phraseOf.current.set(id, phrase)
        shown.current = id
        setReading(draft)
        setReadingId(id)
        // Conta aqui, quando a leitura chega, e não no card: o da gaveta monta de novo a cada vez que ela abre.
        setHint(takeReadingHint(account))
        setStatus('idle')
      },
      () => {
        if (request !== lastRequest.current) return
        inFlight.current = null
        lastFailed.current = phrase
        setStatus('failed')
      },
    )
  }

  function dismiss() {
    lastRequest.current++
    inFlight.current = null
    leave()
    setReading(null)
    setStatus('idle')
  }

  return {
    text,
    setText,
    status,
    reading,
    readingId,
    hint,
    submit: (given) => send(given ?? text),
    retry: () => {
      if (lastFailed.current) send(lastFailed.current)
    },
    dismiss,
    clear: () => {
      dismiss()
      setText('')
    },
    setSaving: (id, saving) => {
      if (saving) savingIds.current.add(id)
      else {
        savingIds.current.delete(id)
        // Recusado com o card já fora da tela: a frase dele não serve mais.
        if (shown.current !== id) phraseOf.current.delete(id)
      }
      setSavingId((current) => (saving ? id : current === id ? null : current))
    },
    saving: reading !== null && savingId === readingId,
    saved: (id) => {
      const phrase = phraseOf.current.get(id)
      phraseOf.current.delete(id)
      const current = shown.current === id
      if (current) dismiss()
      // A frase de agora, e não a do clique: a pessoa pode ter escrito outra enquanto gravava.
      setText((now) => (now === phrase ? '' : now))
      return current
    },
  }
}
