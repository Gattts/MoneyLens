import { expect, test, type Locator } from '@playwright/test'

/** Quantos pixels do canvas têm alguma tinta. */
function paintedPixels(canvas: Locator) {
  return canvas.evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext('2d')
    if (!context) return 0
    const { data } = context.getImageData(0, 0, element.width, element.height)
    let painted = 0
    for (let index = 3; index < data.length; index += 4) if (data[index] > 0) painted++
    return painted
  })
}

test('a tela de entrar desenha a lupa de pontos e mostra a frase', async ({ page }) => {
  await page.goto('/')
  const panel = page.getByRole('banner')
  const canvas = panel.locator('canvas')
  await expect(canvas).toBeVisible()
  await expect.poll(() => paintedPixels(canvas)).toBeGreaterThan(1000)
  await expect(panel.getByText('Cada real, visto de perto.')).toBeAttached()
  await expect(page.getByRole('heading', { level: 1, name: 'Entrar' })).toBeVisible()
})

test('com menos movimento, a lupa já aparece pronta e fica parada', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const canvas = page.getByRole('banner').locator('canvas')
  await expect(canvas).toBeVisible()
  const first = await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
  expect(await paintedPixels(canvas)).toBeGreaterThan(1000)
  await page.waitForTimeout(400)
  expect(await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())).toBe(first)
})

test('o olho da senha mostra e esconde o que foi digitado', async ({ page }) => {
  await page.goto('/')
  const password = page.getByLabel('Senha', { exact: true })
  await password.fill('segredo')
  await expect(password).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Mostrar senha' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await expect(password).toHaveValue('segredo')
  await page.getByRole('button', { name: 'Esconder senha' }).click()
  await expect(password).toHaveAttribute('type', 'password')
})
