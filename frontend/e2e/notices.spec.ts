import { expect, type Page, test } from '@playwright/test'

import { login, unique } from './helpers'

const pad = (value: number) => String(value).padStart(2, '0')
const iso = (day: Date) => `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`

async function expenseCategory(page: Page): Promise<number> {
  const categories: Array<{ id: number; kind: string }> = await (await page.request.get('/api/categories')).json()
  const expense = categories.find((category) => category.kind === 'expense')
  if (!expense) throw new Error('Sem categoria de despesa no banco de teste.')
  return expense.id
}

async function openBell(page: Page) {
  await page.locator('aside').getByRole('button', { name: 'Avisos' }).click()
  return page.getByRole('dialog')
}

test('a fatura que vence amanhã aparece no sino e fica resolvida depois de paga', async ({ page }) => {
  await login(page)
  const today = new Date()
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  // Amanhã dia 1: fecha dia 25 e vence dia 1 do mês seguinte. Senão: fechou dia 1 e vence amanhã, no mesmo mês.
  const turnOfMonth = tomorrow.getDate() === 1
  const cycle = turnOfMonth ? { closing_day: 25, due_day: 1 } : { closing_day: 1, due_day: tomorrow.getDate() }
  const purchase = turnOfMonth
    ? new Date(today.getFullYear(), today.getMonth(), 20)
    : new Date(today.getFullYear(), today.getMonth() - 1, 15)
  const name = unique('Lembrete')
  const card = await (await page.request.post('/api/cards', { data: { name, limit_cents: 300_000, ...cycle } })).json()
  const bought = await page.request.post('/api/transactions', {
    data: {
      description: 'Compra no cartão',
      kind: 'expense',
      amount_cents: 7_880,
      date: iso(purchase),
      category_id: await expenseCategory(page),
      payment_method: 'credit_card',
      card_id: card.id,
    },
  })
  expect(bought.ok()).toBe(true)
  await page.reload() // os dados criados pela API não estão no cache da tela

  const reminder = (panel: ReturnType<Page['getByRole']>, when: string) =>
    panel.getByRole('listitem').filter({ hasText: `Fatura do ${name} vence ${when}` })
  const item = reminder(await openBell(page), 'amanhã')
  await expect(item).toBeVisible()
  await item.getByRole('button', { name: 'Marcar como paga' }).click()
  const invoice = page.getByRole('dialog', { name: `Fatura ${name}` })
  await invoice.getByRole('button', { name: 'Marcar como paga' }).click()
  await invoice.getByRole('button', { name: 'Salvar pagamento' }).click()
  await expect(invoice.getByText(/Paga em/)).toBeVisible()

  await page.reload()
  // Resolvido, o lembrete fica no histórico com a data do vencimento.
  const resolved = reminder(await openBell(page), `em ${pad(tomorrow.getDate())}/${pad(tomorrow.getMonth() + 1)}`)
  await expect(resolved.getByText('Resolvido')).toBeVisible()
  await expect(resolved.getByRole('button', { name: 'Marcar como paga' })).toHaveCount(0)
})

test('cobrança duplicada com Não é fica resolvida e não volta', async ({ page }) => {
  await login(page)
  const description = unique('Duplicada')
  const category = await expenseCategory(page)
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  for (const day of [yesterday, today]) {
    const created = await page.request.post('/api/transactions', {
      data: {
        description,
        kind: 'expense',
        amount_cents: 2_390,
        date: iso(day),
        category_id: category,
        payment_method: 'pix',
      },
    })
    expect(created.ok()).toBe(true)
  }
  await page.reload()

  const duplicate = (panel: ReturnType<Page['getByRole']>) =>
    panel.getByRole('listitem').filter({ hasText: `Possível cobrança duplicada: ${description}` })
  const item = duplicate(await openBell(page))
  await item.getByRole('button', { name: 'Não é' }).click()
  await expect(item.getByText('Resolvido')).toBeVisible()

  await page.reload()
  const again = duplicate(await openBell(page))
  await expect(again).toBeVisible()
  await expect(again.getByRole('button', { name: 'Não é' })).toHaveCount(0)
})
