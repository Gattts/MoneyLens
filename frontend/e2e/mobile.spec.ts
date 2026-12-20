import { expect, test } from '@playwright/test'

import { createTransaction, login, navigate, unique } from './helpers'

test('no celular, o menu abre, navega e dá para lançar um gasto', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: 'Abrir menu' }).click()
  await navigate(page, 'Lançamentos')
  await expect(page.getByRole('heading', { name: 'Lançamentos' })).toBeVisible()
  await createTransaction(page, unique('Café'), '7,50', '🍽️ Comida fora')
})

for (const path of [
  '/',
  '/lancamentos',
  '/fixas',
  '/cartoes',
  '/faturas',
  '/metas',
  '/categorias',
  '/anual',
  '/previsao',
  '/configuracoes',
  '/usuarios',
]) {
  test(`sem rolagem horizontal no celular em ${path}`, async ({ page }) => {
    await login(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
}

test('no celular, a janela da fatura corta a descrição longa e mostra o Mover', async ({ page }) => {
  await login(page)
  const name = unique('Longa')
  const card = await (
    await page.request.post('/api/cards', { data: { name, limit_cents: 300_000, closing_day: 1, due_day: 31 } })
  ).json()
  const open: string = card.current_invoice.month
  const invoice = await (await page.request.get(`/api/cards/${card.id}/invoice?month=${open}`)).json()
  const categories: Array<{ id: number; kind: string }> = await (await page.request.get('/api/categories')).json()
  const description = unique('PAG*FARMACIASAOJOAO LOJA 123 DROGARIA POPULAR')
  const purchase = await page.request.post('/api/transactions', {
    data: {
      description,
      kind: 'expense',
      amount_cents: 1_000,
      date: invoice.period_start, // a data vem do servidor, não do relógio de quem roda o teste
      category_id: categories.find((category) => category.kind === 'expense')?.id,
      payment_method: 'credit_card',
      card_id: card.id,
    },
  })
  expect(purchase.ok()).toBe(true)

  await page.goto('/cartoes')
  await page
    .locator('[data-slot="card"]')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Ver faturas' })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: `Mover ${description}` })).toBeVisible()

  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
  await expect(dialog.getByRole('button', { name: `Mover ${description}` })).toBeInViewport()
  await expect(dialog.getByRole('button', { name: 'Próxima fatura' })).toBeInViewport()
})
