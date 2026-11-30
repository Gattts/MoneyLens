import { expect, type Page, test } from '@playwright/test'

import { login, unique } from './helpers'

const pad = (value: number) => String(value).padStart(2, '0')
const iso = (day: Date) => `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
const month = (day: Date) => iso(day).slice(0, 7)
const WHEN = ['hoje', 'amanhã', 'em 2 dias'] // o texto do lembrete pelos dias até o vencimento

/** Dias de hoje (no fuso local) até `isoDay`, "AAAA-MM-DD". */
function daysUntil(isoDay: string) {
  const [year, monthNumber, day] = isoDay.split('-').map(Number)
  const today = new Date()
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((Date.UTC(year, monthNumber - 1, day) - start) / 86_400_000)
}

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

test('o lembrete da fatura aparece no sino e fica resolvido depois de paga', async ({ page }) => {
  await login(page)
  const today = new Date()
  // Vence hoje pelo contrato: fechou no dia 1 deste mês (ou no dia 25 do mês passado, se hoje é dia 1).
  const firstDay = today.getDate() === 1
  const cycle = firstDay ? { closing_day: 25, due_day: 1 } : { closing_day: 1, due_day: today.getDate() }
  const purchase = new Date(today.getFullYear(), today.getMonth() - 1, firstDay ? 20 : 15)
  const invoiceMonth = new Date(today.getFullYear(), today.getMonth() - (firstDay ? 1 : 0), 1)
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
  // Num fim de semana ou feriado o banco cobra no próximo dia útil, e é essa data que a fatura traz.
  const invoice = await (await page.request.get(`/api/cards/${card.id}/invoice?month=${month(invoiceMonth)}`)).json()
  const days = daysUntil(invoice.due_date)
  test.skip(days > 2, 'O próximo dia útil está a mais de 2 dias: o lembrete ainda não aparece.')
  await page.reload() // os dados criados pela API não estão no cache da tela

  const reminder = (panel: ReturnType<Page['getByRole']>, when: string) =>
    panel.getByRole('listitem').filter({ hasText: `Fatura do ${name} vence ${when}` })
  const item = reminder(await openBell(page), WHEN[days])
  await expect(item).toBeVisible()
  await item.getByRole('button', { name: 'Marcar como paga' }).click()
  const dialog = page.getByRole('dialog', { name: `Fatura ${name}` })
  await dialog.getByRole('button', { name: 'Marcar como paga' }).click()
  await dialog.getByRole('button', { name: 'Salvar pagamento' }).click()
  await expect(dialog.getByText(/Paga em/)).toBeVisible()

  await page.reload()
  // Resolvido, o lembrete fica no histórico com a data do vencimento.
  const [, dueMonth, dueDay] = invoice.due_date.split('-')
  const resolved = reminder(await openBell(page), `em ${dueDay}/${dueMonth}`)
  await expect(resolved.getByText('Resolvido')).toBeVisible()
  await expect(resolved.getByRole('button', { name: 'Marcar como paga' })).toHaveCount(0)
})

test('cobrança duplicada com Não é fica resolvida e não volta', async ({ page }) => {
  await login(page)
  const description = unique('Duplicada')
  const category = await expenseCategory(page)
  const today = new Date()
  for (const day of [today, today]) {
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
