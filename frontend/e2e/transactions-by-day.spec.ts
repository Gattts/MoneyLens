import { expect, type Page, test } from '@playwright/test'

import { expenseCategory, loginAsNewUser, unique } from './helpers'

// O "Hoje" e o "Ontem" de Lançamentos vêm do relógio do aparelho, no fuso de São Paulo (o do navegador dos testes). O
// relógio muda só no navegador: o servidor segue no dia de verdade, e os lançamentos entram com a data escrita.

async function spend(page: Page, description: string, date: string) {
  const created = await page.request.post('/api/transactions', {
    data: {
      description,
      kind: 'expense',
      amount_cents: 1_000,
      date,
      category_id: await expenseCategory(page),
      payment_method: 'pix',
    },
  })
  expect(created.ok()).toBe(true)
}

test('na virada do ano: às 23h30 de 31/12 o dia 31 é Hoje e o 30 é Ontem; à 0h30 de 1º/1, o 31 vira Ontem', async ({
  page,
}) => {
  await loginAsNewUser(page)
  const dinner = unique('Jantar')
  const coffee = unique('Café')
  await spend(page, dinner, '2026-12-31')
  await spend(page, coffee, '2026-12-30')

  // Às 23h30 em São Paulo, o UTC já está em 1º de janeiro.
  await page.clock.setFixedTime(new Date('2026-12-31T23:30:00-03:00'))
  await page.goto('/lancamentos?mes=2026-12')
  await expect(page.getByRole('region', { name: 'Hoje' })).toContainText(dinner)
  await expect(page.getByRole('region', { name: 'Ontem' })).toContainText(coffee)

  await page.clock.setFixedTime(new Date('2027-01-01T00:30:00-03:00'))
  await page.goto('/lancamentos?mes=2026-12')
  await expect(page.getByRole('region', { name: 'Ontem' })).toContainText(dinner)
  await expect(page.getByRole('region', { name: 'Quarta-feira, 30 de dezembro' })).toContainText(coffee)
  await expect(page.getByRole('region', { name: 'Hoje' })).toHaveCount(0)
})

test('às 23h40 em São Paulo, o lançamento feito pela tela fica no dia de hoje, não no dia seguinte do UTC', async ({
  page,
}) => {
  await loginAsNewUser(page)
  await page.clock.setFixedTime(new Date('2026-12-31T23:40:00-03:00'))
  await page.goto('/lancamentos?mes=2026-12')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  const form = page.getByRole('dialog', { name: 'Novo lançamento' })
  const description = unique('Pizza')
  await form.getByLabel('Descrição').fill(description)
  await form.getByLabel('Valor').fill('58,00')
  await expect(form.getByLabel('Data')).toHaveValue('2026-12-31')
  await form.getByLabel('Categoria').selectOption({ label: '🍽️ Comida fora' })
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Lançamento salvo.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Hoje' })).toContainText(description)
  await expect(page.getByRole('region', { name: 'Hoje' })).toContainText('saiu R$ 58,00')
})
