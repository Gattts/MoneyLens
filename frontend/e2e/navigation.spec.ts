import { expect, test } from '@playwright/test'

import { createTransaction, login, navigate, unique } from './helpers'

test('o olho esconde os valores e lembra ao recarregar', async ({ page }) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  const description = unique('Olho')
  await createTransaction(page, description, '987,65', '🍽️ Comida fora')
  const row = page.getByRole('row').filter({ hasText: description })
  await expect(row.getByText('R$ 987,65')).toBeVisible()

  const top = page.getByRole('banner')
  await top.getByRole('button', { name: 'Ocultar valores' }).click()
  await expect(row.getByText('R$ 987,65')).toHaveCount(0)
  await expect(row.getByText('R$ •••••')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('row').filter({ hasText: description }).getByText('R$ •••••')).toBeVisible()
  await expect(page.getByText('R$ 987,65')).toHaveCount(0)

  await top.getByRole('button', { name: 'Mostrar valores' }).click()
  await expect(page.getByRole('row').filter({ hasText: description }).getByText('R$ 987,65')).toBeVisible()
})

test('o fim de uma página longa fica acima da barra', async ({ page }) => {
  await login(page)
  await navigate(page, 'Categorias')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = await page.locator('main').getByRole('button').last().boundingBox()
  const dock = await page.getByRole('navigation', { name: 'Principal' }).boundingBox()
  expect(last!.y + last!.height).toBeLessThanOrEqual(dock!.y)
})

test('o Mais abre acima da barra, leva o mês para Tetos e fecha com Esc', async ({ page }) => {
  await login(page)
  await page.goto('/lancamentos?mes=2026-10')
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name: 'Mais' }).click()
  const more = page.getByRole('dialog', { name: 'Tudo no MoneyLens' })
  await expect(more.getByRole('link', { name: 'Tetos' })).toHaveAttribute('href', '/tetos?mes=2026-10')
  await expect(more.getByRole('link', { name: 'Metas' })).toBeHidden() // no computador, Metas está na barra
  await page.keyboard.press('Escape')
  await expect(more).toBeHidden()
})
