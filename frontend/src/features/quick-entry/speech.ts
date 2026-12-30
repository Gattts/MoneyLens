/** Guarda, neste navegador, que a pessoa já leu o aviso da voz. */
export const VOICE_NOTICE_KEY = 'moneylens:voz-aviso'

export const VOICE_NOTICE_TEXT =
  'Quem transforma a sua voz em texto é o navegador, que pode enviar o áudio para o serviço de voz dele (Google no Chrome, Apple no Safari, Microsoft no Edge). O MoneyLens recebe só o texto.'

/** Depois de duas recusas ao segurar a lente: com um toque, o navegador deixa começar. */
export const VOICE_FALLBACK_HINT = 'Toque no microfone para falar'

/** Um resultado da escuta: as alternativas (o app pede só uma) e se a frase já fechou. */
export type SpeechResultLike = ArrayLike<{ transcript: string }> & { isFinal: boolean }

/** O pedaço da Web Speech API que o app usa. O TypeScript não traz os tipos dela, e o Chrome e o Safari a têm com o prefixo `webkit`. */
export interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResultLike> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type RecognitionCtor = new () => SpeechRecognitionLike

/** O reconhecimento de voz do navegador, ou `null` sem ele (o Firefox, por exemplo). */
export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const scope = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

const BLOCKED = 'O microfone está bloqueado para este site. Libere nas configurações do navegador.'

/** Um `Map`, e não um objeto: assim um código como `constructor` não acha nada herdado. */
const ERROR_TEXTS = new Map([
  ['not-allowed', BLOCKED],
  ['service-not-allowed', BLOCKED],
  ['no-speech', 'Não ouvi nada. Tente de novo.'],
  ['network', 'O reconhecimento de voz precisa de internet.'],
])

/** O texto de um erro da escuta. A escuta cancelada (`aborted`) não mostra nada. */
export function voiceErrorText(code: string): string | null {
  if (code === 'aborted') return null
  return ERROR_TEXTS.get(code) ?? 'Não deu para ouvir agora.'
}

/**
 * As contas que já aceitaram o aviso neste navegador: `["ana", "bia"]`. Lixo, outro formato (o `'1'` de antes) ou
 * `localStorage` que lança valem como nenhuma.
 */
function acceptedAccounts(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(VOICE_NOTICE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((account): account is string => typeof account === 'string') : []
  } catch {
    return []
  }
}

/** Se a conta já aceitou o aviso neste navegador. Com o armazenamento bloqueado, o aviso volta a cada vez. */
export function noticeAccepted(account: string): boolean {
  return acceptedAccounts().includes(account)
}

export function rememberNotice(account: string): void {
  const accounts = acceptedAccounts()
  if (accounts.includes(account)) return
  try {
    localStorage.setItem(VOICE_NOTICE_KEY, JSON.stringify([...accounts, account]))
  } catch {
    // Sem onde guardar, o aviso aparece de novo na próxima vez; a escuta começa do mesmo jeito.
  }
}
