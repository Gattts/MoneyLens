import { expect, test } from '@playwright/test'

import { login } from './helpers'

test('a aparência gravada no aparelho vale antes do app carregar', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('moneylens:aparencia', JSON.stringify({ palette: 'lente', theme_mode: 'escuro' })),
  )
  // Sem o pacote do app: quem pinta é só o public/tema.js.
  await page.route(/\/assets\/.+\.js$/, (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'lente')
  await expect(page.locator('html')).toHaveClass(/dark/)
})

test('o CSP não bloqueia nada ao abrir e entrar', async ({ page }) => {
  const blocked: string[] = []
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) blocked.push(message.text())
  })
  await login(page)
  expect(blocked).toEqual([])
})
