import { expect, type Locator, test } from '@playwright/test'

import { login, navigate, unique } from './helpers'

const pad = (value: number) => String(value).padStart(2, '0')
const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** "janeiro de 2027" a partir de "2027-01", como a tela escreve. */
function label(month: string): string {
  const [year, number] = month.split('-').map(Number)
  return monthLabel.format(new Date(Date.UTC(year, number - 1, 1)))
}

function nextMonth(month: string): string {
  const [year, number] = month.split('-').map(Number)
  return number === 12 ? `${year + 1}-01` : `${year}-${pad(number + 1)}`
}

/** O total da fatura que a janela mostra. */
function total(dialog: Locator): Locator {
  return dialog.getByText('Total', { exact: true }).locator('xpath=following-sibling::p[1]')
}

test('mover a compra para a fatura seguinte e voltar para a da data', async ({ page }) => {
  await login(page)
  const name = unique('Mover')
  const card = await (
    await page.request.post('/api/cards', { data: { name, limit_cents: 300_000, closing_day: 1, due_day: 31 } })
  ).json()
  const open: string = card.current_invoice.month
  const invoice = await (await page.request.get(`/api/cards/${card.id}/invoice?month=${open}`)).json()
  const categories: Array<{ id: number; kind: string }> = await (await page.request.get('/api/categories')).json()
  const expense = categories.find((category) => category.kind === 'expense')
  const description = unique('Compra atrasada')
  const purchase = await page.request.post('/api/transactions', {
    data: {
      description,
      kind: 'expense',
      amount_cents: 12_345,
      date: invoice.period_start, // a data vem do servidor, não do relógio de quem roda o teste
      category_id: expense?.id,
      payment_method: 'credit_card',
      card_id: card.id,
    },
  })
  expect(purchase.ok()).toBe(true)
  await page.reload() // os dados criados pela API não estão no cache da tela

  await navigate(page, 'Cartões')
  await page
    .locator('[data-slot="card"]')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Ver faturas' })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(`Fatura de ${label(open)}`)).toBeVisible()
  await expect(total(dialog)).toHaveText(/123,45/)

  await dialog.getByRole('button', { name: `Mover ${description}` }).click()
  await dialog.getByRole('button', { name: `Para a fatura de ${label(nextMonth(open))}` }).click()
  // o aviso traz o vencimento da fatura seguinte, o mesmo que o servidor manda nos vizinhos
  const [, dueMonth, dueDay] = invoice.neighbors[1].shown_due_date.split('-')
  await expect(
    page.getByText(`Compra movida para a fatura de ${label(nextMonth(open))} (vence em ${dueDay}/${dueMonth}).`, {
      exact: true,
    }),
  ).toBeVisible()
  await expect(dialog.getByText('Nenhuma compra nesta fatura.')).toBeVisible()
  await expect(total(dialog)).toHaveText(/0,00/)

  await dialog.getByRole('button', { name: 'Próxima fatura' }).click()
  await expect(dialog.getByText('A data é de outra fatura; o banco cobrou nesta.')).toBeVisible()
  await expect(total(dialog)).toHaveText(/123,45/)

  await dialog.getByRole('button', { name: `Voltar ${description} para a fatura da data` }).click()
  await expect(page.getByText('Compra de volta à fatura da data.')).toBeVisible()
  await expect(dialog.getByText('Nenhuma compra nesta fatura.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Fatura anterior' }).click()
  await expect(dialog.getByText(description)).toBeVisible()
  await expect(total(dialog)).toHaveText(/123,45/)
})
