import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LupaParticles } from './LupaParticles'

/** Um contexto 2D de mentira: o jsdom não desenha em canvas. */
function fakeContext() {
  return {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    globalAlpha: 1,
    fillStyle: '',
  }
}

function withContext() {
  const context = fakeContext()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  return context
}

function reducedMotion(reduce: boolean) {
  const original = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    ...original(query),
    matches: reduce && query.includes('prefers-reduced-motion'),
  }))
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}

afterEach(() => {
  vi.restoreAllMocks()
  // Volta ao getter do jsdom (a aba visível).
  Reflect.deleteProperty(document, 'hidden')
})

describe('LupaParticles', () => {
  it('é um canvas escondido do leitor de tela', () => {
    const { container } = render(<LupaParticles className="size-32" />)
    const canvas = container.querySelector('canvas')
    expect(canvas).toHaveAttribute('aria-hidden', 'true')
    expect(canvas).toHaveClass('size-32')
  })

  it('com menos movimento, desenha uma vez e não anima', () => {
    reducedMotion(true)
    const context = withContext()
    const frame = vi.spyOn(window, 'requestAnimationFrame')
    render(<LupaParticles />)
    expect(frame).not.toHaveBeenCalled()
    expect(context.arc).toHaveBeenCalled()
    // Desenho final: um ponto por posição da lupa, todos de uma vez.
    expect(context.clearRect).toHaveBeenCalledTimes(1)
  })

  it('sem menos movimento, anima e para quando a aba some', () => {
    reducedMotion(false)
    withContext()
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(7)
    const cancel = vi.spyOn(window, 'cancelAnimationFrame')
    render(<LupaParticles />)
    expect(frame).toHaveBeenCalledTimes(1)

    setHidden(true)
    expect(cancel).toHaveBeenCalledWith(7)

    setHidden(false)
    expect(frame).toHaveBeenCalledTimes(2)
  })

  it('cada quadro desenha e pede o próximo', () => {
    reducedMotion(false)
    const context = withContext()
    const callbacks: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callbacks.push(callback)
      return callbacks.length
    })
    render(<LupaParticles />)
    callbacks[0](1000)
    expect(context.arc).toHaveBeenCalled()
    expect(callbacks).toHaveLength(2)
  })

  it('para ao sair da tela', () => {
    reducedMotion(false)
    withContext()
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(9)
    const cancel = vi.spyOn(window, 'cancelAnimationFrame')
    const { unmount } = render(<LupaParticles />)
    unmount()
    expect(cancel).toHaveBeenCalledWith(9)
  })

  it('sem contexto 2D (jsdom), não faz nada', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const frame = vi.spyOn(window, 'requestAnimationFrame')
    render(<LupaParticles />)
    expect(frame).not.toHaveBeenCalled()
  })
})
