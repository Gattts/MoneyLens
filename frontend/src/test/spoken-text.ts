import { expect } from 'vitest'

/**
 * O que o leitor de tela lê de um trecho da tela: o texto sem o que está em `aria-hidden="true"` (as setas e a
 * máscara "R$ •••••"); o `sr-only` fica, porque é para ele.
 */
export function spokenText(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement
  clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove())
  return (clone.textContent ?? '').replace(/\s+/g, ' ')
}

/** Os rótulos que o leitor de tela lê no lugar do conteúdo (`aria-label`) ou como descrição (`title`). */
function spokenLabels(container: HTMLElement): string {
  return Array.from(container.querySelectorAll('[aria-label], [title]'), (node) =>
    [node.getAttribute('aria-label'), node.getAttribute('title')].filter(Boolean).join(' '),
  ).join(' ')
}

/** A guarda do olho fechado: o leitor de tela não lê bolinhas e ouve "valor oculto" ao menos uma vez. */
export function expectNoMaskSpoken(container: HTMLElement = document.body): void {
  const spoken = spokenText(container)
  expect(spoken).not.toMatch(/•[^]{0,40}/)
  expect(spokenLabels(container)).not.toMatch(/•[^]{0,40}/)
  expect(spoken).toContain('valor oculto')
}
