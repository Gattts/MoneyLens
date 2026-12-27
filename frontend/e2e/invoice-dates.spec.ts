import { expect, test } from '@playwright/test'

import { login, unique } from './helpers'

const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** "janeiro de 2027" a partir de "2027-01", como a tela escreve. */
function label(month: string): string {
  const [year, number] = month.split('-').map(Number)
  return monthLabel.format(new Date(Date.UTC(year, number - 1, 1)))
}

test('conferir as datas da fatura aberta no Resumo', async ({ page }) => {
  await login(page)
  const name = unique('Datas')
  const created = await page.request.post('/api/cards', {
    data: { name, limit_cents: 300_000, closing_day: 5, due_day: 12 },
  })
  expect(created.ok()).toBe(true)
  const open: string = (await created.json()).current_invoice.month
  await page.goto('/financas') // o cartão criado pela API não está no cache da tela

  // Cartão novo: as datas são previstas, e o Resumo lembra de conferi-las.
  const row = page.getByRole('group', { name })
  await expect(row.getByText(/\(previsto\)/).first()).toBeVisible()
  await expect(row.getByText('Confira as datas no app do banco')).toBeVisible()

  await row.getByRole('button', { name: `Conferir datas da fatura de ${label(open)}` }).click()
  const dialog = page.getByRole('dialog', { name: 'Conferir datas' })
  await dialog.getByRole('button', { name: 'Está certo' }).click()
  await expect(dialog).toBeHidden()

  await expect(row.getByText(/\(conferido\)/).first()).toBeVisible()
  await expect(row.getByText('Confira as datas no app do banco')).toBeHidden()
})
