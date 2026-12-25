import { expect, test } from '@playwright/test'

import { login, navigate } from './helpers'

// As animações da spec 13.2: a página nova entra em sequência, e quem pediu menos movimento no aparelho vê tudo
// direto no estado final.

test('a página nova entra com animação', async ({ page }) => {
  await login(page)
  // Marca o bloco da página atual: se a troca de página reaproveitasse o elemento, a marca continuaria lá.
  await page.locator('main > [data-page]').evaluate((element) => element.setAttribute('data-antiga', ''))
  await navigate(page, 'Lançamentos')
  const block = page.locator('main > [data-page]')
  await expect(block).toHaveCount(1)
  expect(await block.getAttribute('data-antiga')).toBeNull()
  await expect(block.locator(':scope > :first-child')).toHaveCSS('animation-name', 'motion-enter')
})

test('com menos movimento, nada se mexe', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await login(page)
  const first = page.locator('main > [data-page] > :first-child')
  await expect(first).toHaveCSS('animation-duration', '0.001s')
  await expect(first).toHaveCSS('animation-delay', '0s')
  await page.getByRole('button', { name: 'Criar' }).click()
  const items = page.getByRole('menu', { name: 'Criar' }).getByRole('menuitem')
  await expect(items).toHaveCount(4)
  for (const item of await items.all()) {
    await expect(item).toHaveCSS('transition-duration', '0.001s')
    await expect(item).toHaveCSS('transition-delay', '0s')
  }
})
