import { expect, type Page, test } from '@playwright/test'

import { createTransaction, focusCoveredByBars, login, navigate, unique } from './helpers'

test('no celular, a barra flutuante navega e dá para lançar um gasto', async ({ page }) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  await expect(page.getByRole('heading', { name: 'Lançamentos' })).toBeVisible()
  await createTransaction(page, unique('Café'), '7,50', '🍽️ Comida fora')
})

test('no celular, o aviso rápido não cobre a pílula do mês: logo depois de salvar, o Próximo mês responde', async ({
  page,
}) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  await createTransaction(page, unique('Aviso'), '12,34', '🍽️ Comida fora') // espera o "Lançamento salvo."
  const before = new URL(page.url()).searchParams.get('mes')
  // Com o aviso por cima, o toque não chega no botão (e o aviso não some com o dedo em cima dele).
  await page.getByRole('button', { name: 'Próximo mês' }).click({ timeout: 3000 })
  await expect.poll(() => new URL(page.url()).searchParams.get('mes')).not.toBe(before)
})

test('no celular, Metas fica no Mais', async ({ page }) => {
  await login(page)
  await expect(
    page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Metas', exact: true }),
  ).toBeHidden()
  await navigate(page, 'Metas')
  await expect(page.getByRole('heading', { name: 'Metas' })).toBeVisible()
})

test('no celular, cada item da barra tem pelo menos 44 × 44', async ({ page }) => {
  await login(page)
  const dock = page.getByRole('navigation', { name: 'Principal' })
  const targets = [...(await dock.getByRole('link').all()), dock.getByRole('button', { name: 'Mais' })]
  expect(targets.length).toBe(4) // Início, Lançamentos, Cartões e Mais
  for (const target of targets) {
    const box = await target.boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
})

test('no celular, o fim de uma página longa fica acima da barra', async ({ page }) => {
  await login(page)
  await navigate(page, 'Categorias')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = await page.locator('main').getByRole('button').last().boundingBox()
  const dock = await page.getByRole('navigation', { name: 'Principal' }).boundingBox()
  expect(last!.y + last!.height).toBeLessThanOrEqual(dock!.y)
})

test('no celular, o foco do teclado nunca fica atrás das barras', async ({ page }) => {
  await login(page)
  await navigate(page, 'Categorias')
  expect(await focusCoveredByBars(page)).toEqual([])
})

test('no celular, a lente abre os atalhos dentro da tela', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page)
  const lens = page.getByRole('button', { name: 'Criar' })
  await lens.click()
  await expect(page.getByRole('menuitem')).toHaveCount(4)
  // Espera os atalhos chegarem ao lugar (a transição de cada um termina em uns 320 ms).
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'))
  for (const target of [lens, ...(await page.getByRole('menuitem').all())]) {
    const box = (await target.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
})

for (const path of [
  '/',
  '/lancamentos',
  // Fora do mês atual, a pílula ganha o "Mês atual": é a barra do topo mais larga.
  '/lancamentos?mes=2020-09',
  '/tetos',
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
    await page.setViewportSize({ width: 390, height: 844 })
    await login(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
}

test('no celular, num mês com aporte, o rodapé de Lançamentos não empurra os valores para fora da tela', async ({
  page,
}) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  // Um mês só deste teste: o rodapé com "Investimentos listados" é o mais comprido que a lista tem.
  const reserve = unique('Reserva')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Descrição').fill(reserve)
  await form.getByLabel('Valor').fill('300,00')
  await form.getByLabel('Data').fill('2031-03-10')
  await form.getByLabel('Categoria').selectOption({ label: '📈 Investimentos' })
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Lançamento salvo.').first()).toBeVisible()
  await page.goto('/lancamentos?mes=2031-03')
  const row = page.getByRole('row').filter({ hasText: reserve })
  await expect(row.getByText('R$ 300,00')).toBeInViewport({ ratio: 1 })
  await expect(row.getByRole('button', { name: `Excluir ${reserve}` })).toBeInViewport({ ratio: 1 })
  await expect(page.getByText(/Investimentos listados/)).toBeInViewport()
})

test('a tela de entrar cabe em 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  // A faixa do painel não empurra o formulário para baixo da dobra.
  await expect(page.getByLabel('Usuário')).toBeInViewport({ ratio: 1 })
})

/** Um cartão com uma compra de descrição longa na fatura aberta, e a janela dessa fatura aberta em Cartões. */
async function openInvoiceWithLongPurchase(page: Page) {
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
  return { dialog, description }
}

test('no celular, a janela da fatura corta a descrição longa e mostra o Mover', async ({ page }) => {
  const { dialog, description } = await openInvoiceWithLongPurchase(page)
  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
  await expect(dialog.getByRole('button', { name: `Mover ${description}` })).toBeInViewport()
  await expect(dialog.getByRole('button', { name: 'Próxima fatura' })).toBeInViewport()
})

test.describe('num celular de 360 px', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('os botões do Mover cabem na tela, com o vencimento inteiro', async ({ page }) => {
    const { dialog, description } = await openInvoiceWithLongPurchase(page)
    await dialog.getByRole('button', { name: `Mover ${description}` }).click()
    const targets = dialog.getByRole('button', { name: /^Para a fatura de / })
    await expect(targets).toHaveCount(2)
    for (const target of await targets.all()) {
      await expect(target).toHaveText(/\(vence em \d\d\/\d\d\)$/)
      await expect(target).toBeInViewport({ ratio: 1 })
      expect(await target.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    }
  })
})
