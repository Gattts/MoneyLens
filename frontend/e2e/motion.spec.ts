import { expect, type Page, test } from '@playwright/test'

import { login, loginAsNewUser, navigate } from './helpers'

// As animações da spec 13.2: a página nova entra em sequência, e quem pediu menos movimento no aparelho vê tudo
// direto no estado final. A capa da Hoje anda em loop, para com a aba escondida e fica parada para quem pediu menos
// movimento.

/** O estado de cada animação da capa da Hoje (as que rodam num elemento de dentro do [data-cover]). */
async function coverAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target
        return target instanceof Element && target.closest('[data-cover]') !== null
      })
      .map((animation) => animation.playState),
  )
}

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
  // Uma pessoa nova, sem cartão: o leque tem os 4 atalhos.
  await loginAsNewUser(page)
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

test('a capa anima e para quando a aba fica escondida', async ({ page }) => {
  // Uma pessoa nova: a capa é a do padrão, Cobre de dia.
  await loginAsNewUser(page)
  await expect(page.locator('[data-cover]')).toHaveAttribute('data-cover', 'cobre-dia')
  await expect.poll(() => coverAnimations(page)).toContain('running')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect
    .poll(async () => {
      const states = await coverAnimations(page)
      return states.length > 0 && states.every((state) => state === 'paused')
    })
    .toBe(true)
})

test('com uma janela aberta por cima, a capa para, e volta ao fechar', async ({ page }) => {
  await loginAsNewUser(page)
  await expect(page.locator('[data-cover]')).toHaveAttribute('data-cover', 'cobre-dia')
  await expect.poll(() => coverAnimations(page)).toContain('running')
  await page.getByRole('button', { name: 'Novo lançamento' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect
    .poll(async () => {
      const states = await coverAnimations(page)
      return states.length > 0 && states.every((state) => state === 'paused')
    })
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(() => coverAnimations(page)).toContain('running')
})

test('com menos movimento, a capa não tem animação', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await loginAsNewUser(page)
  await expect(page.locator('[data-cover]')).toHaveAttribute('data-cover', 'cobre-dia')
  expect(await coverAnimations(page)).toEqual([])
})
