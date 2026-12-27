import { expect, type Locator, test } from '@playwright/test'

import { expenseCategory, iso, loginAsNewUser, unique } from './helpers'

// Cada teste entra como uma pessoa nova: o saldo, as fixas e os avisos escondidos dela não mexem nos dos outros.

/** Onde o texto de dentro termina de fato: a caixa de um bloco não cresce quando o texto vaza dela. */
const textRight = (element: Locator) =>
  element.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getBoundingClientRect().right
  })

test('a Hoje abre com a saudação, a data e a frase', async ({ page }) => {
  await loginAsNewUser(page)
  await expect(page.getByText(/^[A-ZÀ-Ú][a-zà-ú-]+, \d{1,2} de [a-zç]+ · \d{2}:\d{2}$/)).toBeVisible()

  await page.getByRole('button', { name: 'Informe o saldo para ver quanto vai sobrar.' }).click()
  const dialog = page.getByRole('dialog', { name: 'Informar saldo' })
  await dialog.getByLabel('Valor').fill('1.234,56')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText(/^Vai (sobrar|faltar) .+ até \d\d\/\d\d\.$/)).toBeVisible()
})

test('o X esconde o aviso do salário até amanhã', async ({ page }) => {
  await loginAsNewUser(page)
  const notice = page.getByRole('region', { name: 'Aviso', exact: true })
  await expect(notice).toContainText('Cadastre seu salário como fixa')
  await notice.getByRole('button', { name: 'Esconder aviso até amanhã' }).click()
  await expect(page.getByText('Cadastre seu salário como fixa')).toHaveCount(0)

  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Os avisos só entram depois que as consultas terminam: sem esperar, o "não aparece" passaria cedo demais.
  await page.waitForLoadState('networkidle')
  await expect(page.getByText('Cadastre seu salário como fixa')).toHaveCount(0)
})

test('confirmar uma fixa de hoje pelo card Dinheiro', async ({ page }) => {
  await loginAsNewUser(page)
  const description = unique('Fixa')
  const created = await page.request.post('/api/recurring', {
    data: {
      description,
      kind: 'expense',
      amount_cents: 4500,
      category_id: await expenseCategory(page),
      day_of_month: new Date().getDate(),
      payment_method: 'pix',
      start_month: iso(new Date()).slice(0, 7),
    },
  })
  expect(created.ok()).toBe(true)

  await page.reload() // a fixa criada pela API não está no cache da tela
  await page.getByRole('button', { name: `Confirmar ${description}` }).click()
  await expect(page.getByText(`“${description}” confirmada.`)).toBeVisible()
  await expect(page.getByRole('button', { name: `Confirmar ${description}` })).toHaveCount(0)
})

// Review Focus 1: o cadastro aceita nome de usuário de até 50 caracteres e nome de cartão de até 60, sem espaço.
test('nomes longos cabem em 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const letters = Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')
  await loginAsNewUser(page, `pessoa-com-um-nome-de-usuario-bem-comprido-${letters}`)
  const name = `Cartão-${'x'.repeat(53)}`
  // Cartão novo sempre tem as datas da fatura para conferir.
  const card = await page.request.post('/api/cards', {
    data: { name, limit_cents: 300_000, closing_day: 10, due_day: 20 },
  })
  expect(card.ok()).toBe(true)

  await page.reload()
  const notice = page.getByRole('region', { name: 'Aviso', exact: true })
  await expect(notice).toContainText(`Confira as datas da fatura do ${name}`)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  expect(await textRight(page.getByRole('heading', { level: 1 }))).toBeLessThanOrEqual(360)
  expect(await textRight(notice)).toBeLessThanOrEqual(360)
})
