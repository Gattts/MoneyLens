import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { useKeyboardInset } from './useKeyboardInset'

/** A área visível do navegador, de mentira: o teclado do celular a encolhe por baixo (o jsdom não tem uma). */
class FakeViewport extends EventTarget {
  height = window.innerHeight
  offsetTop = 0

  resize(height: number) {
    this.height = height
    this.dispatchEvent(new Event('resize'))
  }

  scroll(offsetTop: number) {
    this.offsetTop = offsetTop
    this.dispatchEvent(new Event('scroll'))
  }
}

function installViewport(height = window.innerHeight, offsetTop = 0) {
  const viewport = new FakeViewport()
  viewport.height = height
  viewport.offsetTop = offsetTop
  Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
  return viewport
}

describe('useKeyboardInset', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'visualViewport')
  })

  it('devolve o que o teclado tira de baixo: a altura da janela menos a da área visível, arredondado', () => {
    installViewport(window.innerHeight - 300.6)
    const { result } = renderHook(() => useKeyboardInset(true))
    expect(result.current).toBe(301)
  })

  it('desconta o deslocamento da área visível (o Safari rola a página para o campo ficar acima do teclado)', () => {
    installViewport(window.innerHeight - 400, 100)
    const { result } = renderHook(() => useKeyboardInset(true))
    expect(result.current).toBe(300)
  })

  it('muda quando o teclado abre e fecha, e com a rolagem da área visível', () => {
    const viewport = installViewport()
    const { result } = renderHook(() => useKeyboardInset(true))
    expect(result.current).toBe(0)
    act(() => viewport.resize(window.innerHeight - 320))
    expect(result.current).toBe(320)
    act(() => viewport.scroll(20))
    expect(result.current).toBe(300)
    act(() => {
      viewport.scroll(0)
      viewport.resize(window.innerHeight)
    })
    expect(result.current).toBe(0)
  })

  it('nunca fica abaixo de 0 (a barra de endereço que some deixa a área visível maior que a janela)', () => {
    installViewport(window.innerHeight + 56)
    const { result } = renderHook(() => useKeyboardInset(true))
    expect(result.current).toBe(0)
  })

  it('inativo (gaveta fechada), é 0, e volta a contar ao ativar', () => {
    installViewport(window.innerHeight - 320)
    const { result, rerender } = renderHook(({ active }) => useKeyboardInset(active), {
      initialProps: { active: false },
    })
    expect(result.current).toBe(0)
    rerender({ active: true })
    expect(result.current).toBe(320)
    rerender({ active: false })
    expect(result.current).toBe(0)
  })

  it('sem VisualViewport (navegador antigo), é 0', () => {
    const { result } = renderHook(() => useKeyboardInset(true))
    expect(result.current).toBe(0)
  })
})
