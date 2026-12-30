import { expect, type Page, test } from '@playwright/test'

import { createCard, iso, loginAsNewUser } from './helpers'

// Quem acaba de entrar não tem fatura a pagar: a resposta de verdade do /api/leftover ganha faturas dos cartões
// criados no teste, cobradas daqui a alguns dias.

type CardRef = { id: number; name: string }

function bill(card: CardRef, dueInDays: number) {
  const due = new Date()
  due.setDate(due.getDate() + dueInDays)
  const day = iso(due)
  return {
    date: day,
    kind: 'invoice',
    name: card.name,
    amount_cents: -45_000,
    balance_after_cents: null,
    card_id: card.id,
    invoice_month: day.slice(0, 7),
    paid_by_other: false,
    status: 'closed',
    due_date: day,
    closing_date: day,
    prepaid_cents: 0,
  }
}

/** Cada cartão com o nome dado ganha uma fatura cobrada daqui a tantos dias. */
async function payable(page: Page, dueInDays: Record<string, number>) {
  await page.route('**/api/leftover', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    const cards: CardRef[] = await (await page.request.get('/api/cards')).json()
    const bills = cards.filter((card) => card.name in dueInDays).map((card) => bill(card, dueInDays[card.name]))
    await route.fulfill({ response, json: { ...json, items: [...json.items, ...bills] } })
  })
}

const shortcut = (page: Page) =>
  page.getByRole('group', { name: 'Atalhos' }).getByRole('button', { name: 'Pagar fatura' })

test('Pagar fatura na Hoje: com uma fatura a pagar, abre a janela dela', async ({ page }) => {
  await loginAsNewUser(page)
  // Sem cartão, sem atalho. Os Atalhos aparecem antes de os cartões chegarem: a Hoje é carregada de novo, e a conferência
  // espera a resposta (a lista vazia) e o "Novo lançamento".
  const noCards = page.waitForResponse((response) => response.url().endsWith('/api/cards'))
  await page.reload()
  await (await noCards).finished()
  await expect(
    page.getByRole('group', { name: 'Atalhos' }).getByRole('button', { name: 'Novo lançamento' }),
  ).toBeVisible()
  await expect(shortcut(page)).toHaveCount(0)
  await createCard(page, 'Nubank')
  await payable(page, { Nubank: 3 })
  await page.goto('/')
  await shortcut(page).click()
  await expect(page.getByRole('dialog', { name: 'Fatura Nubank' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Qual fatura?' })).toHaveCount(0)
})

test('Pagar fatura na Hoje: com duas, pergunta qual, na ordem da cobrança', async ({ page }) => {
  await loginAsNewUser(page)
  await createCard(page, 'Nubank')
  await createCard(page, 'Inter')
  await payable(page, { Inter: 6, Nubank: 3 })
  await page.goto('/')
  await shortcut(page).click()
  const rows = page.getByRole('dialog', { name: 'Qual fatura?' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText(/^Fatura do Nubank de /)
  await expect(rows.nth(1)).toContainText(/^Fatura do Inter de /)
  await rows.nth(1).getByRole('button').click()
  await expect(page.getByRole('dialog', { name: 'Fatura Inter' })).toBeVisible()
})

test('Pagar fatura pelo leque, em Lançamentos: o 5º atalho cabe na tela e abre a fatura', async ({ page }) => {
  // Sem animação, os atalhos já estão no lugar quando são medidos.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await loginAsNewUser(page)
  await createCard(page, 'Nubank')
  await payable(page, { Nubank: 3 })
  // O leque guarda a lista ao abrir: o clique espera os cartões, senão ele abre sem o "Pagar fatura". Só vale a resposta
  // pedida por Lançamentos: a recarga da página Cartões, depois do "Cartão cadastrado.", pode chegar logo depois daqui.
  const cardsLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/cards') &&
      new URL(response.request().headers().referer ?? response.url()).pathname === '/lancamentos',
  )
  await page.goto('/lancamentos')
  await (await cardsLoaded).finished()
  await page.getByRole('button', { name: 'Criar' }).click()
  const menu = page.getByRole('menu', { name: 'Criar' })
  const items = menu.getByRole('menuitem')
  await expect(items).toHaveCount(5)
  await expect(items.last()).toHaveText('Pagar fatura')

  // O círculo e o rótulo de cada atalho ficam dentro da tela e não cobrem os de outro atalho.
  const parts = await menu.locator('[role="menuitem"] > span').evaluateAll((spans) =>
    spans.map((span) => {
      const box = span.getBoundingClientRect()
      return {
        item: span.parentElement?.textContent ?? '',
        top: box.top,
        left: box.left,
        bottom: box.bottom,
        right: box.right,
      }
    }),
  )
  const screen = page.viewportSize()
  expect(screen).not.toBeNull()
  for (const part of parts) {
    expect(part.top, part.item).toBeGreaterThanOrEqual(0)
    expect(part.left, part.item).toBeGreaterThanOrEqual(0)
    expect(part.bottom, part.item).toBeLessThanOrEqual(screen!.height)
    expect(part.right, part.item).toBeLessThanOrEqual(screen!.width)
  }
  const overlaps = parts.flatMap((a, index) =>
    parts
      .slice(index + 1)
      .filter((b) => a.item !== b.item)
      .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
      .map((b) => `${a.item} × ${b.item}`),
  )
  expect(overlaps).toEqual([])

  await items.last().click()
  await expect(page.getByRole('dialog', { name: 'Fatura Nubank' })).toBeVisible()
})
