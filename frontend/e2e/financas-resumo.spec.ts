import { expect, test } from '@playwright/test'

import { expenseCategory, iso, loginAsNewUser, navigate, unique } from './helpers'

// O alto do Resumo no mês atual: as Pendências e o calendário. Cada teste usa uma pessoa nova.

/** O dia `offset` dias depois de hoje, no fuso do aparelho. */
function dayFrom(offset: number) {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
}

test('as Pendências confirmam a fixa atrasada, e ela some', async ({ page }) => {
  await loginAsNewUser(page)
  const description = unique('Academia')
  // Começa no mês passado: a ocorrência de lá ainda está a confirmar, e o "Vai sobrar" a traz como atrasada.
  const created = await page.request.post('/api/recurring', {
    data: {
      description,
      kind: 'expense',
      amount_cents: 9_000,
      category_id: await expenseCategory(page),
      day_of_month: new Date().getDate(),
      payment_method: 'pix',
      start_month: iso(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)).slice(0, 7),
    },
  })
  expect(created.ok()).toBe(true)
  await page.reload() // a fixa criada pela API não está no cache da tela
  await navigate(page, 'Resumo')

  const outstanding = page.getByRole('region', { name: 'Pendências', exact: true })
  const late = outstanding.getByRole('listitem').filter({ hasText: /era para \d\d\/\d\d/ })
  await expect(late).toHaveCount(1)
  // A mesma regra também vence hoje: as duas linhas têm o mesmo Confirmar.
  await expect(outstanding.getByRole('button', { name: `Confirmar ${description}` })).toHaveCount(2)
  await late.getByRole('button', { name: `Confirmar ${description}` }).click()
  await expect(late.getByLabel('Dia em que o dinheiro saiu')).toBeVisible()
  await late.getByRole('button', { name: `Confirmar ${description}` }).click()
  await expect(page.getByText(`“${description}” confirmada.`)).toBeVisible()
  await expect(outstanding.getByRole('listitem').filter({ hasText: /era para \d\d\/\d\d/ })).toHaveCount(0)
  // Só a atrasada saiu: a de hoje continua no bloco.
  await expect(outstanding.getByRole('button', { name: `Confirmar ${description}` })).toHaveCount(1)
})

test('a fixa de hoje confirma num clique nas Pendências, e some também do painel do dia', async ({ page }) => {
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
  await navigate(page, 'Resumo')

  const outstanding = page.getByRole('region', { name: 'Pendências', exact: true })
  // Antes: a fixa de hoje está nas Pendências e no painel do dia (hoje vem escolhido).
  const panel = page.getByRole('region', { name: /, \d{1,2} de \p{L}+$/u })
  await expect(panel.getByRole('button', { name: `Confirmar ${description}` })).toBeVisible()
  await outstanding.getByRole('button', { name: `Confirmar ${description}` }).click()
  await expect(page.getByText(`“${description}” confirmada.`)).toBeVisible()
  await expect(page.getByRole('button', { name: `Confirmar ${description}` })).toHaveCount(0)
  // Depois: o painel do dia mostra a fixa confirmada entre os lançamentos de hoje.
  await expect(panel.getByRole('list', { name: 'Lançamentos' })).toContainText(description)
})

test('o calendário mostra o gasto de hoje e o painel do dia', async ({ page }) => {
  await loginAsNewUser(page)
  const spent = await page.request.post('/api/transactions', {
    data: {
      description: 'Almoço',
      kind: 'expense',
      amount_cents: 3_200,
      date: iso(new Date()),
      category_id: await expenseCategory(page),
      payment_method: 'pix',
    },
  })
  expect(spent.ok()).toBe(true)
  await page.reload() // o lançamento criado pela API não está no cache da tela
  await navigate(page, 'Resumo')

  const grid = page.getByRole('grid', { name: /^Dias de / })
  // No mês atual, hoje já abre escolhido, e o nome do dia diz isso.
  await expect(grid.getByRole('button', { name: /, hoje, escolhido: R\$\s32,00 em gastos/ })).toBeVisible()
  const panel = page.getByRole('region', { name: /, \d{1,2} de \p{L}+$/u })
  await expect(panel).toContainText('Almoço')

  // Outro dia do mês: o painel troca de título.
  const other = dayFrom(0).getDate() === 1 ? 2 : 1
  await grid.getByRole('button', { name: new RegExp(`^${other} de `) }).click()
  await expect(panel).toHaveAccessibleName(new RegExp(`, ${other} de \\p{L}+$`, 'u'))
  await expect(panel).toContainText('Nada neste dia.')
})
