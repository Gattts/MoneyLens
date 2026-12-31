import { expect, type Locator, test } from '@playwright/test'

import { iso, loginAsNewUser, touchArea } from './helpers'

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

// Spec 8.11: foco visível por cima da capa. A seta tem a cor do texto do aviso, e um anel colado nela, da mesma cor,
// some; o atalho é claro sobre o céu claro do Cobre. O contorno sai sólido, afastado do botão e na cor do texto em
// volta, que tem o contraste conferido contra o vidro do aviso e contra o céu. A frase sem saldo também é um botão.
test('o foco do teclado na seta do aviso, no Novo lançamento e na frase aparece por cima da capa', async ({ page }) => {
  await loginAsNewUser(page)
  const notice = page.getByRole('region', { name: 'Aviso', exact: true })
  const column = page.locator('.today-column')
  const targets = [
    { target: notice.getByRole('link', { name: 'Cadastrar salário' }), around: notice },
    { target: page.getByRole('button', { name: 'Novo lançamento' }), around: column },
    { target: page.getByRole('button', { name: 'Informe o saldo para ver quanto vai sobrar.' }), around: column },
  ]
  for (const { target, around } of targets) {
    // Pelo teclado, para valer o :focus-visible.
    await target.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(target).toBeFocused()
    // A cor do contorno anda com o motion-press (150 ms): vale a do fim.
    const outline = () =>
      target.evaluate((node) => {
        const style = getComputedStyle(node)
        return {
          visible: node.matches(':focus-visible'),
          style: style.outlineStyle,
          width: Number.parseFloat(style.outlineWidth),
          offset: Number.parseFloat(style.outlineOffset),
          color: style.outlineColor,
        }
      })
    const text = await around.evaluate((node) => getComputedStyle(node).color)
    await expect.poll(outline).toMatchObject({ visible: true, style: 'solid', color: text })
    const { width, offset } = await outline()
    expect(width).toBeGreaterThanOrEqual(2)
    expect(offset).toBeGreaterThanOrEqual(2)
  }
})

test('com uma fixa atrasada, a Hoje avisa 1 pendência e a seta leva às Pendências do Resumo', async ({ page }) => {
  await loginAsNewUser(page)
  const now = new Date()
  const yesterday = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  await page.route('**/api/leftover', async (route) => {
    const response = await route.fetch()
    const real = await response.json()
    await route.fulfill({
      response,
      json: {
        ...real,
        pending_until_today: [
          { rule_id: 990_001, description: 'Fixa atrasada', date: yesterday, amount_cents: -4_500 },
        ],
      },
    })
  })
  await page.reload()

  const notice = page.getByRole('region', { name: 'Aviso', exact: true })
  await expect(notice).toContainText('Você tem 1 pendência')
  await expect(page.getByRole('region', { name: 'Dinheiro', exact: true })).not.toContainText('Fixa atrasada')
  await notice.getByRole('link', { name: 'Ver pendências' }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/financas')
  const outstanding = page.getByRole('region', { name: 'Pendências', exact: true })
  await expect(outstanding).toBeVisible()
  await expect(outstanding).toContainText('Fixa atrasada')
  // O foco vai ao título, e o # sai do endereço. No computador o bloco já aparece: a página não pula.
  await expect(page.getByRole('heading', { name: 'Pendências', exact: true })).toBeFocused()
  await expect.poll(() => new URL(page.url()).hash).toBe('')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

// Os 44px de toque do card Dinheiro são só do celular (o mobile.spec confere lá): no computador, o card segue compacto.
test('no computador, o card Dinheiro segue compacto: o botão e o link não crescem', async ({ page }) => {
  await loginAsNewUser(page) // sem saldo: o card mostra o Informar saldo
  const money = page.getByRole('region', { name: 'Dinheiro', exact: true })
  expect((await touchArea(money.getByRole('button', { name: 'Informar saldo' }))).height).toBeLessThan(44)
  expect((await touchArea(money.getByRole('link', { name: 'Finanças', exact: true }))).height).toBeLessThan(44)
})

// Review Focus 1: o cadastro aceita nome de usuário de até 50 caracteres e nome de cartão de até 60, sem espaço. O nome
// leva pontos, e não hífens: o navegador já quebra a linha depois de um hífen, e aí o teste não provaria a quebra no
// meio da palavra.
test('nomes longos cabem em 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const letters = Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')
  await loginAsNewUser(page, `pessoa.com.um.nome.de.usuario.bem.comprido.${letters}`)
  const name = `Cartão-${'x'.repeat(53)}`
  // Cartão novo sempre tem as datas da fatura para conferir.
  const card = await page.request.post('/api/cards', {
    data: { name, limit_cents: 300_000, closing_day: 10, due_day: 20 },
  })
  expect(card.ok()).toBe(true)

  await page.reload()
  const notice = page.getByRole('region', { name: 'Aviso', exact: true })
  await expect(notice).toContainText(/Confira as datas da fatura de \p{L}+( de \d{4})? do /u)
  await expect(notice).toContainText(` do ${name}`)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  expect(await textRight(page.getByRole('heading', { level: 1 }))).toBeLessThanOrEqual(360)
  expect(await textRight(notice)).toBeLessThanOrEqual(360)
})
