import { useRef, useState } from 'react'

import { api } from '@/lib/api'
import { todayIso } from '@/lib/dates'
import type { TransactionDraft } from '@/lib/types'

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
  /** Manda a frase dada (a da voz) ou a do campo. */
  submit: (text?: string) => void
  /** Manda de novo a última frase que falhou. */
  retry: () => void
  /** Fecha o card (e esquece uma leitura em andamento), com a frase no campo. */
  dismiss: () => void
  /** Limpa a frase e fecha o card. */
  clear: () => void
}

/** A frase de lançar: o que está no campo, a leitura do servidor e o estado do pedido. */
export function useQuickEntry(): QuickEntry {
  const [text, setText] = useState('')
  const [status, setStatus] = useState<QuickEntryStatus>('idle')
  const [reading, setReading] = useState<TransactionDraft | null>(null)
  const [readingId, setReadingId] = useState(0)
  /** O número do último pedido: a resposta de um pedido anterior que chega depois é descartada. */
  const lastRequest = useRef(0)
  /** A frase em leitura agora, para não mandar a mesma duas vezes. */
  const inFlight = useRef<string | null>(null)
  /** A frase que falhou por último, para o "Tentar de novo". */
  const lastFailed = useRef<string | null>(null)

  function send(given: string) {
    // Corta por letra, e não por unidade do JavaScript: assim um emoji no limite não fica partido ao meio.
    const phrase = Array.from(given).slice(0, MAX_PHRASE).join('')
    if (!phrase.trim() || phrase === inFlight.current) return
    const request = ++lastRequest.current
    inFlight.current = phrase
    setText(phrase)
    setReading(null)
    setStatus('reading')
    // A data vai na hora do envio: com a tela aberta na virada da meia-noite, vale o dia novo.
    api.transactions.parse({ text: phrase, today: todayIso() }).then(
      (draft) => {
        if (request !== lastRequest.current) return
        inFlight.current = null
        lastFailed.current = null
        setReading(draft)
        setReadingId((current) => current + 1)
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
    setReading(null)
    setStatus('idle')
  }

  return {
    text,
    setText,
    status,
    reading,
    readingId,
    submit: (given) => send(given ?? text),
    retry: () => {
      if (lastFailed.current) send(lastFailed.current)
    },
    dismiss,
    clear: () => {
      dismiss()
      setText('')
    },
  }
}
