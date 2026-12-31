import { expect, test } from '@playwright/test'

import { expenseCategory, iso, loginAsNewUser, navigate, openBell, unique } from './helpers'

// Cada fluxo usa uma pessoa nova: o saldo e os avisos de sobra dela não mudam o sino dos outros testes.

test('informar o saldo e ver o card', async ({ page }) => {
  await loginAsNewUser(page)
  await navigate(page, 'Resumo')
  await page.getByRole('button', { name: 'Informar saldo' }).click()
  const dialog = page.getByRole('dialog', { name: 'Informar saldo' })
  await dialog.getByLabel('Valor').fill('1.234,56')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText(/Saldo de hoje: R\$\s1\.234,56/)).toBeVisible()
  // Sem fixa de receita, a conta vai até o fim do mês; a frase do alto do Resumo diz quanto sobra.
  await expect(page.locator('main header').getByText(/^Vai sobrar ↑ R\$\s1\.234,56 até \d\d\/\d\d\.$/)).toBeVisible()
  await expect(page.getByText('Até o fim do mês')).toBeVisible()
})

test('antecipar a fatura aberta e ver antecipado', async ({ page }) => {
  await loginAsNewUser(page)
  const name = unique('Antecipar')
  const created = await page.request.post('/api/cards', {
    data: { name, limit_cents: 300_000, closing_day: 10, due_day: 20 },
  })
  expect(created.ok()).toBe(true)
  const card = (await created.json()) as { id: number }
  // A compra de hoje está sempre na fatura aberta, qualquer que seja o dia.
  const bought = await page.request.post('/api/transactions', {
    data: {
      description: 'Compra no cartão',
      kind: 'expense',
      amount_cents: 10_000,
      date: iso(new Date()),
      category_id: await expenseCategory(page),
      payment_method: 'credit_card',
      card_id: card.id,
    },
  })
  expect(bought.ok()).toBe(true)
  await page.reload() // os dados criados pela API não estão no cache da tela

  await navigate(page, 'Cartões')
  await page
    .locator('[data-slot="card"]')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Ver faturas' })
    .click()
  const dialog = page.getByRole('dialog', { name: `Fatura ${name}` })
  await dialog.getByRole('button', { name: 'Antecipar pagamento' }).click()
  await dialog.getByRole('button', { name: 'Salvar pagamento' }).click()
  await expect(dialog.getByText('Aberta · antecipado R$ 100,00')).toBeVisible()
})

test('ver Vai faltar dinheiro no sino', async ({ page }) => {
  await loginAsNewUser(page)
  await navigate(page, 'Resumo')
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  // O saldo de ontem (R$ 10,00) menos o Pix de hoje (R$ 50,00): o saldo de hoje já é negativo.
  const saved = await page.request.post('/api/account-balance', {
    data: { amount_cents: 1_000, as_of: iso(yesterday) },
  })
  expect(saved.ok()).toBe(true)
  const spent = await page.request.post('/api/transactions', {
    data: {
      description: 'Pix de hoje',
      kind: 'expense',
      amount_cents: 5_000,
      date: iso(today),
      category_id: await expenseCategory(page),
      payment_method: 'pix',
    },
  })
  expect(spent.ok()).toBe(true)
  await page.reload()

  const text = 'Vai faltar dinheiro hoje: o saldo já está R$ 40,00 no vermelho'
  // No topo do Resumo (o aviso de destaque) e no sino.
  await expect(page.getByRole('main').getByText(text)).toBeVisible()
  const panel = await openBell(page)
  await expect(panel.getByText(text)).toBeVisible()
})
