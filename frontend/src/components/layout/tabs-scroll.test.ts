import { describe, expect, it } from 'vitest'

import { centeredScrollLeft, edgeFades } from './tabs-scroll'

describe('centeredScrollLeft', () => {
  const view = { clientWidth: 300, scrollWidth: 900 }

  it('centraliza a aba quando dá', () => {
    expect(centeredScrollLeft(view, { offsetLeft: 500, offsetWidth: 100 })).toBe(400)
  })

  it('não passa das pontas', () => {
    expect(centeredScrollLeft(view, { offsetLeft: 0, offsetWidth: 100 })).toBe(0)
    expect(centeredScrollLeft(view, { offsetLeft: 800, offsetWidth: 100 })).toBe(600)
  })

  it('com tudo cabendo, não rola', () => {
    expect(centeredScrollLeft({ clientWidth: 900, scrollWidth: 900 }, { offsetLeft: 800, offsetWidth: 100 })).toBe(0)
  })
})

describe('edgeFades', () => {
  it('o esmaecido aparece do lado em que há mais abas', () => {
    expect(edgeFades(0, 300, 900)).toEqual({ left: false, right: true })
    expect(edgeFades(300, 300, 900)).toEqual({ left: true, right: true })
    expect(edgeFades(600, 300, 900)).toEqual({ left: true, right: false })
  })

  it('com tudo cabendo, não há esmaecido', () => {
    expect(edgeFades(0, 900, 900)).toEqual({ left: false, right: false })
  })

  it('uma sobra de até 1px (arredondamento do navegador) não conta', () => {
    expect(edgeFades(1, 300, 900)).toEqual({ left: false, right: true })
    expect(edgeFades(599, 300, 900)).toEqual({ left: true, right: false })
    expect(edgeFades(0, 300, 301)).toEqual({ left: false, right: false })
  })
})
