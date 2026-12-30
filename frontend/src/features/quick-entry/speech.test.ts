import { afterEach, describe, expect, it, vi } from 'vitest'

import { FakeRecognition } from '@/test/fake-speech'

import {
  noticeAccepted,
  recognitionCtor,
  rememberNotice,
  VOICE_FALLBACK_HINT,
  VOICE_NOTICE_KEY,
  VOICE_NOTICE_TEXT,
  voiceErrorText,
} from './speech'

const BLOCKED = 'O microfone está bloqueado para este site. Libere nas configurações do navegador.'
const OTHER = 'Não deu para ouvir agora.'

describe('os textos da voz', () => {
  it('o aviso e a dica têm o texto da spec', () => {
    expect(VOICE_NOTICE_TEXT).toBe(
      'Quem transforma a sua voz em texto é o navegador, que pode enviar o áudio para o serviço de voz dele (Google no Chrome, Apple no Safari, Microsoft no Edge). O MoneyLens recebe só o texto.',
    )
    expect(VOICE_FALLBACK_HINT).toBe('Toque no microfone para falar')
    expect(VOICE_NOTICE_KEY).toBe('moneylens:voz-aviso')
  })

  it.each([
    ['not-allowed', BLOCKED],
    ['service-not-allowed', BLOCKED],
    ['no-speech', 'Não ouvi nada. Tente de novo.'],
    ['network', 'O reconhecimento de voz precisa de internet.'],
    ['audio-capture', OTHER],
    ['language-not-supported', OTHER],
    ['constructor', OTHER],
    ['aborted', null],
  ])('o erro %s', (code, text) => {
    expect(voiceErrorText(code)).toBe(text)
  })
})

describe('o aviso da primeira vez', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('fica guardado por conta: outra conta no mesmo navegador vê o aviso', () => {
    expect(noticeAccepted('ana')).toBe(false)
    rememberNotice('ana')
    expect(noticeAccepted('ana')).toBe(true)
    expect(noticeAccepted('bia')).toBe(false)
    rememberNotice('bia')
    rememberNotice('ana')
    expect(JSON.parse(localStorage.getItem(VOICE_NOTICE_KEY)!)).toEqual(['ana', 'bia'])
    expect(noticeAccepted('bia')).toBe(true)
  })

  it.each(['1', '{', '{"ana": true}', 'null'])('o guardado %j, de outro formato, vale como nada aceito', (stored) => {
    localStorage.setItem(VOICE_NOTICE_KEY, stored)
    expect(noticeAccepted('ana')).toBe(false)
    rememberNotice('ana')
    expect(JSON.parse(localStorage.getItem(VOICE_NOTICE_KEY)!)).toEqual(['ana'])
  })

  it('com o armazenamento quebrado, o aviso volta e nada quebra', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('sem espaço')
    })
    expect(noticeAccepted('ana')).toBe(false)
    expect(() => rememberNotice('ana')).not.toThrow()
  })
})

describe('recognitionCtor', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'SpeechRecognition')
    Reflect.deleteProperty(window, 'webkitSpeechRecognition')
  })

  it('sem voz no navegador (Firefox), não há', () => {
    expect(recognitionCtor()).toBeNull()
  })

  it('acha o nome com o prefixo do Chrome e do Safari', () => {
    Object.assign(window, { webkitSpeechRecognition: FakeRecognition })
    expect(recognitionCtor()).toBe(FakeRecognition)
  })

  it('prefere o nome sem prefixo', () => {
    class Other extends FakeRecognition {}
    Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: Other })
    expect(recognitionCtor()).toBe(FakeRecognition)
  })
})
