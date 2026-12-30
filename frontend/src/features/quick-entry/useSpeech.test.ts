import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { installFakeSpeech } from '@/test/fake-speech'

import { rememberNotice, VOICE_FALLBACK_HINT, VOICE_NOTICE_KEY } from './speech'
import { useSpeech } from './useSpeech'

const BLOCKED = 'O microfone está bloqueado para este site. Libere nas configurações do navegador.'

function listen(account = 'ana') {
  const onFinal = vi.fn()
  const hook = renderHook(() => useSpeech(onFinal, account))
  return { ...hook, onFinal }
}

describe('useSpeech sem voz no navegador', () => {
  it('não tem voz, e o start não faz nada', () => {
    const { result } = listen()
    expect(result.current.supported).toBe(false)
    act(() => result.current.start())
    expect(result.current.noticeOpen).toBe(false)
    expect(result.current.listening).toBe(false)
  })
})

describe('useSpeech', () => {
  const Fake = installFakeSpeech()
  const last = () => Fake.instances.at(-1)!
  beforeEach(() => {
    rememberNotice('ana')
  })
  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('o aviso só na primeira vez', () => {
    localStorage.removeItem(VOICE_NOTICE_KEY)
    const first = listen()
    act(() => first.result.current.start())
    expect(first.result.current.noticeOpen).toBe(true)
    expect(Fake.instances).toHaveLength(0)

    act(() => first.result.current.acceptNotice())
    expect(JSON.parse(localStorage.getItem(VOICE_NOTICE_KEY)!)).toEqual(['ana'])
    expect(first.result.current.noticeOpen).toBe(false)
    expect(last().start).toHaveBeenCalledTimes(1)
    expect(last()).toMatchObject({ lang: 'pt-BR', interimResults: true, continuous: false, maxAlternatives: 1 })
    first.unmount()

    const again = listen()
    act(() => again.result.current.start())
    expect(again.result.current.noticeOpen).toBe(false)
    expect(Fake.instances).toHaveLength(2)
    expect(last().start).toHaveBeenCalledTimes(1)
  })

  it('a conta que nunca aceitou vê o aviso, mesmo com outra conta já tendo aceitado neste navegador', () => {
    const { result } = listen('bia')
    act(() => result.current.start())
    expect(result.current.noticeOpen).toBe(true)
    expect(Fake.instances).toHaveLength(0)
    act(() => result.current.acceptNotice())
    expect(JSON.parse(localStorage.getItem(VOICE_NOTICE_KEY)!)).toEqual(['ana', 'bia'])
  })

  it('"Agora não" fecha o aviso sem começar nem guardar', () => {
    localStorage.removeItem(VOICE_NOTICE_KEY)
    const { result } = listen()
    act(() => result.current.start())
    act(() => result.current.dismissNotice())
    expect(result.current.noticeOpen).toBe(false)
    expect(Fake.instances).toHaveLength(0)
    expect(localStorage.getItem(VOICE_NOTICE_KEY)).toBeNull()
  })

  it('"ouvindo" só depois que o navegador confirma', () => {
    const { result } = listen()
    act(() => result.current.start())
    expect(result.current.listening).toBe(false)
    act(() => last().emitStart())
    expect(result.current.listening).toBe(true)
  })

  it('os resultados parciais e o final', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('gastei 32', false))
    expect(result.current.partial).toBe('gastei 32')
    expect(onFinal).not.toHaveBeenCalled()
    act(() => last().emitResult('gastei 32 no almoço', true))
    act(() => last().emitEnd())
    expect(onFinal).toHaveBeenCalledTimes(1)
    expect(onFinal).toHaveBeenCalledWith('gastei 32 no almoço')
    expect(result.current.listening).toBe(false)
    expect(result.current.partial).toBe('')
  })

  it('o ✓ pede ao navegador para fechar a frase', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('almoço 32', false))
    act(() => result.current.stop())
    expect(last().stop).toHaveBeenCalledTimes(1)
    act(() => last().emitResult('almoço 32', true))
    act(() => last().emitEnd())
    expect(onFinal).toHaveBeenCalledTimes(1)
    expect(onFinal).toHaveBeenCalledWith('almoço 32')
  })

  it('o silêncio manda o parcial; sem parcial, nada', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('café 8', false))
    act(() => last().emitEnd())
    expect(onFinal).toHaveBeenCalledWith('café 8')

    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitEnd())
    expect(onFinal).toHaveBeenCalledTimes(1)
  })

  it('cancelar e esconder a aba param sem ler', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('café 8', false))
    act(() => result.current.cancel())
    expect(last().abort).toHaveBeenCalledTimes(1)
    expect(result.current.listening).toBe(false)
    act(() => last().emitError('aborted'))
    expect(onFinal).not.toHaveBeenCalled()
    expect(result.current.error).toBeNull()

    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('café 9', false))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(last().abort).toHaveBeenCalledTimes(1)
    expect(result.current.listening).toBe(false)
    act(() => last().emitEnd())
    expect(onFinal).not.toHaveBeenCalled()
  })

  it.each([
    ['not-allowed', BLOCKED],
    ['service-not-allowed', BLOCKED],
    ['no-speech', 'Não ouvi nada. Tente de novo.'],
    ['network', 'O reconhecimento de voz precisa de internet.'],
    ['audio-capture', 'Não deu para ouvir agora.'],
    ['aborted', null],
  ])('o erro %s', (code, text) => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitError(code))
    expect(result.current.error).toBe(text)
    expect(result.current.listening).toBe(false)
    expect(onFinal).not.toHaveBeenCalled()
  })

  it('o erro no meio da frase não manda o parcial para a leitura', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('almoço 32', false))
    act(() => last().emitError('network'))
    expect(result.current.error).toBe('O reconhecimento de voz precisa de internet.')
    expect(onFinal).not.toHaveBeenCalled()
  })

  it('um resultado que chega depois do final não manda outra frase', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('almoço 32', true))
    act(() => last().emitResult('almoço 32 reais', true))
    act(() => last().emitEnd())
    expect(onFinal).toHaveBeenCalledTimes(1)
    expect(onFinal).toHaveBeenCalledWith('almoço 32')
  })

  it('a frase final vai para a leitura e o app encerra a escuta (stop)', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('almoço 32', true))
    expect(onFinal).toHaveBeenCalledWith('almoço 32')
    // Sem esperar o navegador perceber o silêncio: o microfone não fica aberto depois da frase.
    expect(last().stop).toHaveBeenCalledTimes(1)
    act(() => last().emitEnd())
    expect(onFinal).toHaveBeenCalledTimes(1)
    expect(result.current.listening).toBe(false)
  })

  it('o erro sai na próxima escuta', () => {
    const { result } = listen()
    act(() => result.current.start())
    act(() => last().emitError('no-speech'))
    act(() => result.current.start())
    expect(result.current.error).toBeNull()
  })

  it('o toque recusado mostra o erro da permissão', () => {
    Fake.failStarts = 1
    const { result } = listen()
    act(() => result.current.start())
    expect(result.current.error).toBe(BLOCKED)
    expect(result.current.listening).toBe(false)
  })

  it('o toque recusado antes do onstart (o microfone bloqueado no Chrome) mostra o erro, e não a dica', () => {
    const { result } = listen()
    act(() => result.current.start())
    act(() => last().emitError('not-allowed'))
    expect(result.current.error).toBe(BLOCKED)
    expect(result.current.hint).toBeNull()
    expect(Fake.instances).toHaveLength(1)
  })

  it('o segurar recusado duas vezes vira a dica, sem erro', () => {
    Fake.failStarts = 2
    const { result } = listen()
    act(() => result.current.start({ fromHold: true }))
    expect(result.current.error).toBeNull()
    expect(result.current.hint).toBeNull()
    act(() => result.current.release())
    expect(Fake.instances).toHaveLength(2)
    expect(result.current.hint).toBe(VOICE_FALLBACK_HINT)
    expect(result.current.error).toBeNull()
  })

  it('o segurar recusado pelo not-allowed antes do onstart também tenta de novo ao soltar', () => {
    const { result } = listen()
    act(() => result.current.start({ fromHold: true }))
    act(() => last().emitError('not-allowed'))
    expect(result.current.error).toBeNull()
    act(() => result.current.release())
    expect(Fake.instances).toHaveLength(2)
    act(() => last().emitError('not-allowed'))
    expect(result.current.hint).toBe(VOICE_FALLBACK_HINT)
    expect(result.current.error).toBeNull()
  })

  it('o segurar que começa ao soltar', () => {
    Fake.failStarts = 1
    const { result } = listen()
    act(() => result.current.start({ fromHold: true }))
    act(() => result.current.release())
    expect(last().start).toHaveBeenCalledTimes(1)
    act(() => last().emitStart())
    expect(result.current.listening).toBe(true)
    expect(result.current.hint).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('depois da nova tentativa ao soltar, o próximo segurar que começa não é trocado por outro ao soltar', () => {
    Fake.failStarts = 1
    const { result } = listen()
    act(() => result.current.start({ fromHold: true }))
    act(() => result.current.release())
    act(() => last().emitStart())
    act(() => last().emitEnd())
    act(() => result.current.start({ fromHold: true }))
    act(() => last().emitStart())
    act(() => result.current.release())
    expect(Fake.instances).toHaveLength(3)
    expect(last().abort).not.toHaveBeenCalled()
    expect(result.current.listening).toBe(true)
  })

  it('soltar depois de um segurar que deu certo não abre outra escuta', () => {
    const { result } = listen()
    act(() => result.current.start({ fromHold: true }))
    act(() => last().emitStart())
    act(() => result.current.release())
    expect(Fake.instances).toHaveLength(1)
    expect(result.current.listening).toBe(true)
  })

  it('a recusa que chega depois de soltar a lente tenta de novo na hora', () => {
    const { result } = listen()
    act(() => result.current.start({ fromHold: true }))
    act(() => result.current.release())
    expect(Fake.instances).toHaveLength(1)
    act(() => last().emitError('not-allowed'))
    expect(Fake.instances).toHaveLength(2)
    expect(last().start).toHaveBeenCalledTimes(1)
    expect(result.current.error).toBeNull()
    act(() => last().emitError('not-allowed'))
    expect(Fake.instances).toHaveLength(2)
    expect(result.current.hint).toBe(VOICE_FALLBACK_HINT)
  })

  it('tocar de novo antes de o navegador começar troca a escuta', () => {
    const { result, onFinal } = listen()
    act(() => result.current.start())
    const first = last()
    act(() => first.emitResult('café 8', false))
    act(() => result.current.start())
    expect(first.abort).toHaveBeenCalledTimes(1)
    expect(Fake.instances).toHaveLength(2)
    act(() => first.emitEnd())
    expect(onFinal).not.toHaveBeenCalled()
    act(() => last().emitStart())
    expect(result.current.listening).toBe(true)
  })

  it('cancelar limpa o erro e a dica', () => {
    const { result } = listen()
    act(() => result.current.start())
    act(() => last().emitError('no-speech'))
    act(() => result.current.cancel())
    expect(result.current.error).toBeNull()

    Fake.failStarts = 2
    act(() => result.current.start({ fromHold: true }))
    act(() => result.current.release())
    expect(result.current.hint).toBe(VOICE_FALLBACK_HINT)
    act(() => result.current.cancel())
    expect(result.current.hint).toBeNull()
  })

  it('desmontar para a escuta', () => {
    const { result, unmount, onFinal } = listen()
    act(() => result.current.start())
    act(() => last().emitStart())
    act(() => last().emitResult('café 8', false))
    unmount()
    expect(last().abort).toHaveBeenCalledTimes(1)
    last().emitEnd()
    expect(onFinal).not.toHaveBeenCalled()
  })
})
