import { useCallback, useEffect, useRef, useState } from 'react'

import {
  noticeAccepted,
  recognitionCtor,
  rememberNotice,
  type SpeechRecognitionLike,
  VOICE_FALLBACK_HINT,
  voiceErrorText,
} from './speech'

export interface Speech {
  /** O navegador tem reconhecimento de voz. Sem ele, não há microfone. */
  supported: boolean
  /** Só depois que o navegador confirma que começou a ouvir. */
  listening: boolean
  /** O que já foi ouvido, enquanto ouve. */
  partial: string
  error: string | null
  /** A dica do microfone, depois de duas recusas ao segurar a lente. */
  hint: string | null
  /** O aviso da primeira vez está aberto. */
  noticeOpen: boolean
  start: (options?: { fromHold?: boolean }) => void
  /** O ✓: o navegador fecha a frase, e ela vai para a leitura. */
  stop: () => void
  /** Para sem ler: o que foi ouvido se perde. */
  cancel: () => void
  /** O dedo saiu da lente: se o navegador recusou começar durante o segurar, tenta de novo. */
  release: () => void
  /** "Continuar": guarda o aviso e começa a ouvir (o toque no botão conta como gesto para o navegador). */
  acceptNotice: () => void
  /** "Agora não". */
  dismissNotice: () => void
  /** A pessoa escreveu ou mandou uma frase: o erro e a dica da voz saem. */
  clearMessages: () => void
}

/** De onde veio o pedido de ouvir: um toque, o segurar da lente ou a nova tentativa ao soltar. */
type Attempt = 'tap' | 'hold' | 'release'

interface Session {
  recognition: SpeechRecognitionLike
  attempt: Attempt
  /** O navegador confirmou que começou a ouvir. */
  started: boolean
  /** A frase já foi para a leitura, ou a escuta deu erro: o fim não manda mais nada. */
  settled: boolean
  /** O que foi ouvido até agora. */
  heard: string
}

const BLOCKED_CODES = new Set(['not-allowed', 'service-not-allowed'])

/**
 * A voz do navegador: uma escuta por frase, em português do Brasil, com os resultados parciais. A frase final vai
 * para `onFinal`; sem ela, o que foi ouvido até o silêncio. Nada grava sozinho: a leitura mostra o "Entendi assim".
 * O aviso da primeira vez é por `account`: outra conta no mesmo navegador também o vê.
 */
export function useSpeech(onFinal: (text: string) => void, account: string): Speech {
  const [supported] = useState(() => recognitionCtor() !== null)
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [noticeOpen, setNoticeOpen] = useState(false)
  /** A escuta de agora. Os eventos de uma escuta que já não é esta (cancelada ou trocada) são ignorados. */
  const session = useRef<Session | null>(null)
  /** O dedo ainda está na lente. */
  const holding = useRef(false)
  /** O navegador recusou começar com o dedo na tela: ao soltar, o app tenta de novo. */
  const retryPending = useRef(false)
  const onFinalRef = useRef(onFinal)
  useEffect(() => {
    onFinalRef.current = onFinal
  })

  const cancel = useCallback(() => {
    const current = session.current
    session.current = null
    holding.current = false
    retryPending.current = false
    current?.recognition.abort()
    setListening(false)
    setPartial('')
    setError(null)
    setHint(null)
  }, [])

  useEffect(() => {
    function hide() {
      if (document.visibilityState === 'hidden' && session.current) cancel()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      cancel()
    }
  }, [cancel])

  /**
   * O navegador não deixou começar. No toque, alguns só contam o gesto quando o dedo sai: durante o segurar, o app
   * tenta de novo ao soltar (ou já, se o dedo saiu antes da recusa); depois disso, sobra a dica do microfone.
   */
  function refuse(attempt: Attempt) {
    if (attempt !== 'hold') setHint(VOICE_FALLBACK_HINT)
    else if (holding.current) retryPending.current = true
    else begin('release')
  }

  function begin(attempt: Attempt) {
    const Recognition = recognitionCtor()
    if (!Recognition) return
    const previous = session.current
    session.current = null
    previous?.recognition.abort()
    retryPending.current = false
    setListening(false)
    setPartial('')
    setError(null)
    setHint(null)

    const recognition = new Recognition()
    recognition.lang = 'pt-BR'
    recognition.interimResults = true
    recognition.continuous = false
    recognition.maxAlternatives = 1
    const current: Session = { recognition, attempt, started: false, settled: false, heard: '' }
    const live = () => session.current === current

    recognition.onstart = () => {
      if (!live()) return
      current.started = true
      setListening(true)
    }
    recognition.onresult = (event) => {
      if (!live() || current.settled) return
      const results = Array.from(event.results)
      current.heard = results
        .map((result) => result[0]?.transcript ?? '')
        .join('')
        .trim()
      setPartial(current.heard)
      // A frase vai assim que o navegador a fecha, e o app encerra a escuta: sem isso, alguns navegadores deixam o
      // microfone aberto. O fim da escuta, logo depois, não manda de novo.
      if (results.at(-1)?.isFinal && current.heard) {
        current.settled = true
        onFinalRef.current(current.heard)
        recognition.stop()
      }
    }
    recognition.onerror = (event) => {
      if (!live()) return
      current.settled = true
      if (BLOCKED_CODES.has(event.error) && !current.started && attempt !== 'tap') refuse(attempt)
      else setError(voiceErrorText(event.error))
    }
    recognition.onend = () => {
      if (!live()) return
      session.current = null
      setListening(false)
      setPartial('')
      // O silêncio: o navegador encerrou sem fechar a frase, e vai o que foi ouvido.
      if (!current.settled && current.heard) onFinalRef.current(current.heard)
    }

    session.current = current
    try {
      recognition.start()
    } catch (caught) {
      session.current = null
      if (attempt !== 'tap') refuse(attempt)
      else
        setError(
          voiceErrorText(caught instanceof DOMException && caught.name === 'NotAllowedError' ? 'not-allowed' : ''),
        )
    }
  }

  function start(options?: { fromHold?: boolean }) {
    if (!recognitionCtor()) return
    if (!noticeAccepted(account)) {
      setNoticeOpen(true)
      return
    }
    holding.current = options?.fromHold === true
    begin(holding.current ? 'hold' : 'tap')
  }

  function stop() {
    session.current?.recognition.stop()
  }

  function release() {
    if (!holding.current) return
    holding.current = false
    if (retryPending.current) begin('release')
  }

  function acceptNotice() {
    rememberNotice(account)
    setNoticeOpen(false)
    holding.current = false
    begin('tap')
  }

  return {
    supported,
    listening,
    partial,
    error,
    hint,
    noticeOpen,
    start,
    stop,
    cancel,
    release,
    acceptNotice,
    dismissNotice: () => setNoticeOpen(false),
    clearMessages: () => {
      setError(null)
      setHint(null)
    },
  }
}
