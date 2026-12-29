import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { DEFAULT_APPEARANCE, setAppearance } from '@/lib/appearance'

import { Cover } from './Cover'
import { SCENES, sceneFor } from './scenes'

const cover = () => document.body.querySelector('[data-cover]')

function showTab(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

afterEach(() => {
  act(() => setAppearance(DEFAULT_APPEARANCE))
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('sceneFor', () => {
  it.each([
    ['cobre', false, 'cobre-dia'],
    ['cobre', true, 'cobre-noite'],
    ['lente', false, 'lente-dia'],
    ['lente', true, 'lente-noite'],
    ['pb', false, 'pb-dia'],
    ['pb', true, 'pb-noite'],
  ] as const)('%s, com escuro %s, dá %s', (palette, dark, scene) => {
    expect(sceneFor(palette, dark)).toBe(scene)
  })

  it('SCENES traz as seis cenas', () => {
    expect([...SCENES].sort()).toEqual(['cobre-dia', 'cobre-noite', 'lente-dia', 'lente-noite', 'pb-dia', 'pb-noite'])
  })
})

describe('Cover', () => {
  it('a capa fica no body, atrás de tudo, escondida do leitor de tela', () => {
    const { container } = render(<Cover />)
    const element = cover()
    expect(element).not.toBeNull()
    expect(container.contains(element)).toBe(false)
    expect(element).toHaveAttribute('aria-hidden', 'true')
    expect(element).toHaveAttribute('data-cover', 'cobre-dia')
    expect(element).toHaveClass('pointer-events-none', 'fixed', 'inset-0', '-z-1')
    expect(element?.querySelector('svg')).not.toBeNull()
  })

  it('troca na hora quando a aparência muda', () => {
    render(<Cover />)
    act(() => setAppearance({ palette: 'lente', theme_mode: 'escuro' }))
    expect(cover()).toHaveAttribute('data-cover', 'lente-noite')
    act(() => setAppearance({ palette: 'pb', theme_mode: 'claro' }))
    expect(cover()).toHaveAttribute('data-cover', 'pb-dia')
  })

  // O data-cover diz qual cena devia estar; aqui, a parte que só aquela cena tem prova que ela é a desenhada.
  it.each([
    ['cobre', 'claro', "[data-anim='flock']"],
    ['cobre', 'escuro', "[data-anim='shooting-star']"],
    ['lente', 'claro', "[data-anim='birds']"],
    ['lente', 'escuro', "[data-part='fox']"],
    ['pb', 'claro', "[data-part='sled']"],
    ['pb', 'escuro', "[data-anim='lantern']"],
  ] as const)('a paleta %s no modo %s desenha a cena dela', (palette, mode, part) => {
    act(() => setAppearance({ palette, theme_mode: mode }))
    render(<Cover />)
    expect(cover()?.querySelector(part)).not.toBeNull()
  })

  it('para com a aba escondida e volta com ela visível', () => {
    render(<Cover />)
    expect(cover()).not.toHaveAttribute('data-paused')
    act(() => showTab('hidden'))
    expect(cover()).toHaveAttribute('data-paused')
    act(() => showTab('visible'))
    expect(cover()).not.toHaveAttribute('data-paused')
  })

  it('já abre parada quando a aba abre escondida', () => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    render(<Cover />)
    expect(cover()).toHaveAttribute('data-paused')
  })
})
