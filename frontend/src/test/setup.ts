import '@testing-library/jest-dom/vitest'
import './animation-event'

import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// O jsdom não tem matchMedia; o app consulta o claro/escuro do aparelho por ele. (Os testes do worker rodam sem window.)
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

// O jsdom não desenha em canvas: sem o pacote canvas, o getContext dele só reclama no console. Aqui ele responde null,
// como um navegador sem canvas; os testes que precisam de um contexto 2D trocam por um de mentira.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = () => null
}

afterEach(() => {
  cleanup()
})
