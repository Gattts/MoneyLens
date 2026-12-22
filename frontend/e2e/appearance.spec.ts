import { expect, test } from '@playwright/test'

import { login, navigate } from './helpers'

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

test('trocar paleta e modo em Configurações vale depois de recarregar e em outro navegador', async ({
  page,
  browser,
}) => {
  const html = page.locator('html')
  await login(page)
  await navigate(page, 'Configurações')
  const saved = page.waitForResponse((response) => response.url().endsWith('/api/auth/me/aparencia'))
  await page.getByRole('radiogroup', { name: 'Paleta' }).getByText('Preto e branco').click()
  await saved
  const savedMode = page.waitForResponse((response) => response.url().endsWith('/api/auth/me/aparencia'))
  await page.getByRole('radiogroup', { name: 'Modo' }).getByText('Escuro').click()
  await savedMode
  await page.reload()
  await expect(html).toHaveAttribute('data-palette', 'pb')
  await expect(html).toHaveClass(/dark/)

  // Outro navegador, sem a cópia do aparelho: quem manda é a conta.
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  await login(otherPage)
  await expect(otherPage.locator('html')).toHaveAttribute('data-palette', 'pb')
  await expect(otherPage.locator('html')).toHaveClass(/dark/)
  await other.close()

  // O banco do e2e é de todos os testes: volta ao padrão.
  const back = page.waitForResponse((response) => response.url().endsWith('/api/auth/me/aparencia'))
  await page.getByRole('radiogroup', { name: 'Paleta' }).getByText('Cobre e petróleo').click()
  await back
  const backMode = page.waitForResponse((response) => response.url().endsWith('/api/auth/me/aparencia'))
  await page.getByRole('radiogroup', { name: 'Modo' }).getByText('Automático').click()
  await backMode
  await expect(html).toHaveAttribute('data-palette', 'cobre')
})
