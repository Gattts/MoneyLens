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

test('com duas abas, a escolha feita numa vale na outra sem recarregar, e o olho também', async ({ page, context }) => {
  const isSave = (response: { url(): string }) => response.url().endsWith('/api/auth/me/aparencia')
  await login(page)
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('heading', { name: 'Início' })).toBeVisible()

  await navigate(page, 'Configurações')
  const saved = page.waitForResponse(isSave)
  await page.getByRole('radiogroup', { name: 'Paleta' }).getByText('Lente').click()
  await saved
  await expect(other.locator('html')).toHaveAttribute('data-palette', 'lente')

  // O claro/escuro da outra aba parte da Lente: não devolve à conta a paleta que ela tinha.
  const toggled = other.waitForResponse(isSave)
  await other.getByRole('button', { name: 'Usar tema escuro' }).click()
  expect(await (await toggled).json()).toMatchObject({ palette: 'lente', theme_mode: 'escuro' })
  await expect(page.locator('html')).toHaveClass(/dark/)

  // O olho fechado numa aba esconde os valores na outra.
  await page.getByRole('button', { name: 'Ocultar valores' }).click()
  await expect(other.getByRole('button', { name: 'Mostrar valores' })).toBeVisible()

  // O banco do e2e é de todos os testes: volta ao padrão.
  const back = page.waitForResponse(isSave)
  await page.getByRole('radiogroup', { name: 'Paleta' }).getByText('Cobre e petróleo').click()
  await back
  const backMode = page.waitForResponse(isSave)
  await page.getByRole('radiogroup', { name: 'Modo' }).getByText('Automático').click()
  await backMode
  await expect(other.locator('html')).toHaveAttribute('data-palette', 'cobre')
})
