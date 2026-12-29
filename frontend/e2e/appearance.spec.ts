import { expect, test } from '@playwright/test'

import { login, loginAsNewUser, navigate } from './helpers'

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
  await expect(other.getByRole('heading', { level: 1 })).toBeVisible()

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

test('a capa da Hoje troca com a paleta e o modo', async ({ page }) => {
  const isSave = (response: { url(): string }) => response.url().endsWith('/api/auth/me/aparencia')
  // Uma pessoa nova: a aparência dela começa no padrão e não mexe na dos outros testes.
  await loginAsNewUser(page)
  const cover = page.locator('[data-cover]')
  await expect(cover).toHaveAttribute('data-cover', 'cobre-dia')

  // No computador, o claro/escuro fica na barra do topo; no celular, no menu da conta.
  const toggled = page.waitForResponse(isSave)
  const toggle = page.getByRole('banner').getByRole('button', { name: 'Usar tema escuro' })
  if (await toggle.isVisible()) await toggle.click()
  else {
    await page.getByRole('button', { name: 'Menu da conta' }).click()
    await page.getByRole('menuitem', { name: 'Usar tema escuro' }).click()
  }
  await toggled
  await expect(cover).toHaveAttribute('data-cover', 'cobre-noite')

  // O modo já está em Escuro: falta a paleta.
  await navigate(page, 'Configurações')
  const saved = page.waitForResponse(isSave)
  await page.getByRole('radiogroup', { name: 'Paleta' }).getByText('Lente').click()
  await saved
  await navigate(page, 'Hoje')
  await expect(cover).toHaveAttribute('data-cover', 'lente-noite')

  // Fora da Hoje, a capa nem existe na tela.
  await navigate(page, 'Lançamentos')
  await expect(page.locator('[data-cover]')).toHaveCount(0)
})
