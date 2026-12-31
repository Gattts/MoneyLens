import { expect, type Locator, type Page, test } from '@playwright/test'

import {
  createTransaction,
  expenseCategory,
  focusCoveredByBars,
  hiddenByBars,
  iso,
  login,
  loginAsNewUser,
  navigate,
  touchArea,
  transactionRow,
  unique,
} from './helpers'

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

test('no celular, a barra mostra Hoje, Finanças e Metas', async ({ page }) => {
  await login(page)
  const dock = page.getByRole('navigation', { name: 'Principal' })
  for (const name of ['Hoje', 'Finanças', 'Metas'])
    await expect(dock.getByRole('link', { name, exact: true })).toBeVisible()
  await navigate(page, 'Metas')
  await expect(page.getByRole('heading', { name: 'Metas' })).toBeVisible()
})

test('no celular, cada item da barra tem pelo menos 44 × 44', async ({ page }) => {
  await login(page)
  const dock = page.getByRole('navigation', { name: 'Principal' })
  const targets = await dock.getByRole('link').all()
  expect(targets.length).toBe(3) // Hoje, Finanças e Metas
  for (const target of targets) {
    const box = await target.boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
})

// Spec 8.11: no celular, alvos de toque de pelo menos 44px, também nas abas de Finanças.
test('no celular, cada aba de Finanças tem pelo menos 44 × 44 e a página não rola para o lado', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page)
  await navigate(page, 'Lançamentos')
  const targets = await page.getByRole('navigation', { name: 'Finanças' }).getByRole('link').all()
  expect(targets).toHaveLength(5)
  for (const target of targets) {
    const area = await touchArea(target)
    expect(area.width).toBeGreaterThanOrEqual(44)
    expect(area.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('no celular, o aviso rápido não cobre as abas de Finanças: logo depois de salvar, a aba Planejamento responde', async ({
  page,
}) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  await createTransaction(page, unique('Aviso'), '12,34', '🍽️ Comida fora') // espera o "Lançamento salvo."
  // Com o aviso por cima, o toque não chega na aba (e o aviso não some com o dedo em cima dele).
  const tabs = page.getByRole('navigation', { name: 'Finanças' })
  const bar = (await tabs.boundingBox())!
  // O aviso entra descendo do alto: a conta vale para onde ele para.
  const toast = page.locator('[data-sonner-toast]').first()
  await expect.poll(async () => (await toast.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(bar.y + bar.height)
  await tabs.getByRole('link', { name: 'Planejamento', exact: true }).click({ timeout: 3000 })
  await expect.poll(() => new URL(page.url()).pathname).toBe('/planejamento')
})

test('no celular de 360 × 740, as cinco abas cabem sem rolar', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await login(page)
  await page.goto('/planejamento')
  const tabs = page.getByRole('navigation', { name: 'Finanças' })
  // Com cinco abas, a linha cabe na cápsula: nada rola, e todas ficam inteiras à vista.
  const scroller = tabs.locator('.finance-tabs')
  expect(await scroller.evaluate((view) => view.scrollWidth - view.clientWidth)).toBeLessThanOrEqual(0)
  for (const name of ['Resumo', 'Lançamentos', 'Cartões', 'Fixas', 'Planejamento'])
    await expect(tabs.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

// A seta do aviso tem 36px desenhados e a área de toque estendida a 44px (o ::after); o X tem 44px. Um toque a 21px
// do meio, nos quatro lados, ainda cai no botão.
test('no celular, a seta e o X do aviso têm alvo de toque de pelo menos 44 × 44', async ({ page }) => {
  await loginAsNewUser(page)
  const notice = page.getByRole('region', { name: 'Aviso', exact: true })
  const targets = [
    notice.getByRole('link', { name: 'Cadastrar salário' }),
    notice.getByRole('button', { name: 'Esconder aviso até amanhã' }),
  ]
  for (const target of targets) {
    await expect(target).toBeVisible()
    const hits = await target.evaluate((node) => {
      const box = node.getBoundingClientRect()
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
      return [
        [-21, 0],
        [21, 0],
        [0, -21],
        [0, 21],
      ].map(([dx, dy]) => {
        const hit = document.elementFromPoint(x + dx, y + dy)
        return hit !== null && node.contains(hit)
      })
    })
    expect(hits).toEqual([true, true, true, true])
  }
})

/** "AAAA-MM-DD" de `offset` dias depois de hoje, no fuso do aparelho. */
function dayFrom(offset: number) {
  const now = new Date()
  return iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset))
}

/** "AAAA-MM" de `offset` meses depois de `month`. */
function monthAfter(month: string, offset: number) {
  const [year, number] = month.split('-').map(Number)
  return iso(new Date(year, number - 1 + offset, 1)).slice(0, 7)
}

/** Os alvos com menos de 44 × 44 de toque, ou com parte do próprio desenho coberta por um vizinho. */
async function smallTargets(targets: Array<[string, Locator]>) {
  const small = []
  for (const [label, target] of targets) {
    const { height, width, lost } = await touchArea(target)
    if (height < 44 || width < 44 || lost.length > 0) small.push({ label, height, width, lost: lost.slice(0, 3) })
  }
  return small
}

/**
 * Todos os tipos de linha a resolver em qualquer dia do mês: a fixa atrasada e as faturas entram na resposta de verdade
 * do /api/leftover; a fatura vencida e as próximas são de um cartão de verdade, e a janela delas abre com dados reais.
 * Há também um café de hoje, para o calendário.
 */
async function withEveryPendingRow(page: Page) {
  const name = unique('Toque')
  const card = await (
    await page.request.post('/api/cards', { data: { name, limit_cents: 300_000, closing_day: 10, due_day: 20 } })
  ).json()
  const open: string = card.current_invoice.month
  const spent = await page.request.post('/api/transactions', {
    data: {
      description: 'Café',
      kind: 'expense',
      amount_cents: 750,
      date: dayFrom(0),
      category_id: await expenseCategory(page),
      payment_method: 'pix',
    },
  })
  expect(spent.ok()).toBe(true)
  const invoice = (month: string, status: 'overdue' | 'closed', due: string) => ({
    date: status === 'overdue' ? dayFrom(0) : due,
    kind: 'invoice',
    name,
    amount_cents: -12_000,
    balance_after_cents: null,
    card_id: card.id,
    invoice_month: month,
    status,
    due_date: due,
  })
  await page.route('**/api/leftover', async (route) => {
    const response = await route.fetch()
    const real = await response.json()
    await route.fulfill({
      response,
      json: {
        ...real,
        pending_until_today: [
          { rule_id: 990_001, description: 'Fixa atrasada', date: dayFrom(-1), amount_cents: -4_500 },
          { rule_id: 990_002, description: 'Fixa de hoje', date: dayFrom(0), amount_cents: -4_500 },
        ],
        // Na lista: a fatura vencida, a fixa atrasada, a fixa de hoje e a fatura de daqui a 3 dias, logo acima do Ver
        // mais; a de daqui a 5 dias fica escondida.
        items: [
          ...real.items,
          invoice(open, 'overdue', dayFrom(-1)),
          invoice(monthAfter(open, 1), 'closed', dayFrom(3)),
          invoice(monthAfter(open, 2), 'closed', dayFrom(5)),
        ],
      },
    })
  })
  await page.reload() // os dados criados pela API não estão no cache da tela
}

// Spec 8.11: no celular, alvos de toque de pelo menos 44px, também dentro do card Dinheiro. As linhas a resolver
// ficam nas Pendências do Resumo (o teste de 360 px, logo abaixo).
test('no celular, cada botão e link do card Dinheiro tem alvo de toque de pelo menos 44 × 44, sem cobrir o vizinho', async ({
  page,
}) => {
  await loginAsNewUser(page) // sem saldo: o card mostra o Informar saldo
  const spent = await page.request.post('/api/transactions', {
    data: {
      description: 'Café',
      kind: 'expense',
      amount_cents: 750,
      date: dayFrom(0),
      category_id: await expenseCategory(page),
      payment_method: 'pix',
    },
  })
  expect(spent.ok()).toBe(true)
  await page.reload() // o lançamento criado pela API não está no cache da tela

  const money = page.getByRole('region', { name: 'Dinheiro', exact: true })
  await expect(money.getByRole('link', { name: 'Ver todos' })).toBeVisible()
  expect(
    await smallTargets([
      ['Finanças →', money.getByRole('link', { name: 'Finanças', exact: true })],
      ['Informar saldo', money.getByRole('button', { name: 'Informar saldo' })],
      ['Ver todos', money.getByRole('link', { name: 'Ver todos' })],
    ]),
  ).toEqual([])
})

// Q-26: o chip diz "R$ X, dos quais R$ Y previstos". O `Chip` é flex com vão entre os itens: o "dos quais" solto
// virava um item, com a vírgula longe do valor e, no 360, partido em duas linhas.
test('no celular de 360 px, o "dos quais" do chip cola a vírgula no valor e não se parte no meio', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await loginAsNewUser(page)
  const categories: { id: number; kind: string }[] = await (await page.request.get('/api/categories')).json()
  const income = categories.find((category) => category.kind === 'income')!.id
  const now = new Date()
  // Uma receita lançada e o salário de hoje ainda a confirmar: "Receitas ↑ R$ 6.000,00, dos quais R$ 1.000,00 previstos".
  const freela = await page.request.post('/api/transactions', {
    data: {
      description: 'Freela',
      kind: 'income',
      amount_cents: 500_000,
      date: iso(now),
      category_id: income,
      payment_method: 'pix',
    },
  })
  expect(freela.ok()).toBe(true)
  const salary = await page.request.post('/api/recurring', {
    data: {
      description: 'Salário',
      kind: 'income',
      amount_cents: 100_000,
      category_id: income,
      day_of_month: now.getDate(),
      payment_method: 'pix',
      start_month: iso(now).slice(0, 7),
    },
  })
  expect(salary.ok()).toBe(true)
  await page.reload()
  await navigate(page, 'Resumo')

  const chip = page.locator('[data-slot="chip"]').filter({ hasText: /^Receitas.*dos quais/ })
  await expect(chip).toBeVisible()
  const measure = await chip.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    let text: Text | null = null
    for (let next = walker.nextNode(); next; next = walker.nextNode()) {
      if (next.textContent?.includes(', dos quais')) text = next as Text
    }
    const value = text!.previousSibling as HTMLElement
    const at = text!.textContent!.indexOf(',')
    const comma = document.createRange()
    comma.setStart(text!, at)
    comma.setEnd(text!, at + 1)
    const words = document.createRange()
    words.setStart(text!, at)
    words.setEnd(text!, text!.textContent!.indexOf('quais') + 'quais'.length)
    const tops = new Set(Array.from(words.getClientRects(), (rect) => Math.round(rect.top)))
    return { gap: comma.getBoundingClientRect().left - value.getBoundingClientRect().right, lines: tops.size }
  })
  // A vírgula começa onde o valor termina, e ", dos quais" fica numa linha só.
  expect(measure.gap).toBeLessThanOrEqual(1)
  expect(measure.lines).toBe(1)
})

// O mais estreito dos celulares comuns: cada dia do calendário tem só 1/7 da largura do card.
test('no celular de 360 px, cada dia do calendário e cada botão das Pendências tem alvo de pelo menos 44 × 44', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await loginAsNewUser(page)
  await withEveryPendingRow(page)
  await navigate(page, 'Resumo')

  const outstanding = page.getByRole('region', { name: 'Pendências', exact: true })
  const pay = (detail: RegExp) =>
    outstanding
      .getByRole('listitem')
      .filter({ hasText: detail })
      .getByRole('button', { name: /^Marcar como paga/ })
  const overdue = pay(/venceu/)
  const upcoming = pay(/vence \d/)
  await expect(overdue).toBeVisible()
  await expect(upcoming).toBeVisible()
  expect
    .soft(
      await smallTargets([
        ['Confirmar da fixa atrasada', outstanding.getByRole('button', { name: 'Confirmar Fixa atrasada' })],
        ['Marcar como paga da fatura vencida', overdue],
        ['Confirmar da fixa de hoje', outstanding.getByRole('button', { name: 'Confirmar Fixa de hoje' })],
        ['Marcar como paga da fatura dos próximos dias', upcoming],
        ['Ver mais', outstanding.getByRole('button', { name: 'Ver mais 1 pendência' })],
      ]),
    )
    .toEqual([])

  // As divisórias entre as linhas ficam retas: a linha não é arredondada, e o anel do foco fica num pseudo-elemento
  // (banca 24, R24-3).
  const radii = await outstanding
    .getByRole('listitem')
    .evaluateAll((items) => items.map((item) => getComputedStyle(item).borderBottomLeftRadius))
  expect(new Set(radii)).toEqual(new Set(['0px']))

  // O `all()` não espera: a grade pode ainda ser o esqueleto (os lançamentos e as faturas do mês chegando).
  const grid = page.getByRole('grid', { name: /^Dias de / })
  await expect(grid.getByRole('button', { name: /, hoje/ })).toBeVisible()
  const days = await grid.getByRole('button').all()
  expect(days.length).toBeGreaterThanOrEqual(28)
  expect.soft(await smallTargets(days.map((day, index): [string, Locator] => [`dia ${index + 1}`, day]))).toEqual([])
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

// No celular pequeno, as Pendências ficam abaixo da frase e dos chips, e a caixa rosa dos avisos (aqui com três) vem
// depois delas e alonga a página: o "Ver pendências" da Hoje leva até elas. O Resumo herda a rolagem da Hoje, por isso
// a Hoje começa no topo. Com `slowBell`, os alertas do sino só chegam depois do toque, quando as Pendências já tiraram o
// # do endereço (banca 24, R24-2).
for (const { viewport, slowBell } of [
  { viewport: { width: 360, height: 740 }, slowBell: false },
  { viewport: { width: 375, height: 667 }, slowBell: false },
  { viewport: { width: 375, height: 667 }, slowBell: true },
]) {
  test(`no celular de ${viewport.width} × ${viewport.height}${slowBell ? ', com o sino atrasado' : ''}, o Ver pendências da Hoje põe o título e o 1º botão das Pendências à vista`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await loginAsNewUser(page)
    let releaseBell = () => {}
    const bellHeld = new Promise<void>((resolve) => (releaseBell = resolve))
    if (slowBell) {
      await page.route('**/api/alerts', async (route) => {
        if (route.request().method() === 'GET') await bellHeld
        await route.fallback()
      })
    }
    await page.route('**/api/notices', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      const reminder = (id: number, kind: string, description: string, due: string) => ({
        id,
        kind,
        data: { description, amount_cents: 9_990, due_date: due },
        created_at: new Date().toISOString(),
        read_at: null,
        closed_at: null,
      })
      await route.fulfill({
        json: {
          unread: 3,
          items: [
            reminder(990_101, 'recurring_due_today', 'Conta de luz', dayFrom(0)),
            reminder(990_102, 'recurring_overdue', 'Academia', dayFrom(-1)),
            reminder(990_103, 'recurring_due_today', 'Internet', dayFrom(0)),
          ],
        },
      })
    })
    await withEveryPendingRow(page)
    const notice = page.getByRole('region', { name: 'Aviso', exact: true })
    await expect(notice).toContainText(/Você tem \d+ pendências/)
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)

    // O toque vai na seta onde ela está: o `tap()` do Playwright rolaria a Hoje antes, e o Resumo herdaria a rolagem.
    const arrow = notice.getByRole('link', { name: 'Ver pendências' })
    await expect(arrow).toBeInViewport({ ratio: 1 })
    const box = (await arrow.boundingBox())!
    // Guarda todo aviso rápido que aparecer daqui em diante.
    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { seenToasts: string[] }).seenToasts = seen
      new MutationObserver(() => {
        for (const toast of document.querySelectorAll('[data-sonner-toast]')) seen.push(toast.textContent ?? '')
      }).observe(document.body, { childList: true, subtree: true, characterData: true })
    })
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect(page.getByText('Conta de luz', { exact: false }).first()).toBeVisible()
    const title = page.getByRole('heading', { name: 'Pendências', exact: true })
    await expect(title).toBeFocused()
    await expect(title).toBeInViewport()
    await expect.poll(() => new URL(page.url()).hash).toBe('')
    if (slowBell) {
      const bell = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/alerts')
      releaseBell()
      await bell
    }
    // Q-38: a contagem do sino ("Você tem N avisos") não aparece na chegada, nem por um instante: ela cobriria a 1ª
    // pendência. O `toHaveCount(0)` não serve: ele espera, e o aviso some sozinho em 4 s.
    await page.waitForTimeout(500)
    const toasts = await page.evaluate(() => (window as unknown as { seenToasts: string[] }).seenToasts)
    expect(toasts.filter((text) => /^Você tem \d+ avisos?$/.test(text))).toEqual([])
    const first = page.getByRole('region', { name: 'Pendências', exact: true }).getByRole('button').first()
    expect(await hiddenByBars([title, first])).toEqual([])
  })
}

test('no celular, o Tentar de novo do card Dinheiro tem alvo de toque de pelo menos 44 × 44', async ({ page }) => {
  await loginAsNewUser(page)
  await page.route('**/api/leftover', (route) => route.fulfill({ status: 500, json: { detail: 'Falhou.' } }))
  await page.reload()
  const money = page.getByRole('region', { name: 'Dinheiro', exact: true })
  // O erro do servidor ainda tenta mais duas vezes (1 s e 2 s) antes do aviso.
  const retry = money.getByRole('button', { name: 'Não deu para carregar. Tentar de novo' })
  await expect(retry).toBeVisible({ timeout: 15_000 })
  expect(await smallTargets([['Tentar de novo', retry]])).toEqual([])
})

test('no celular, o foco do teclado nunca fica atrás da barra na Hoje', async ({ page }) => {
  await loginAsNewUser(page)
  expect(await focusCoveredByBars(page)).toEqual([])
})

test('no celular, o fim de uma página longa fica acima da barra', async ({ page }) => {
  await login(page)
  await navigate(page, 'Categorias')
  // A lista chega depois da troca de rota: rolar antes dela deixaria o fim da página mais para baixo.
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = await page.locator('main').getByRole('button').last().boundingBox()
  const dock = await page.getByRole('navigation', { name: 'Principal' }).boundingBox()
  expect(last!.y + last!.height).toBeLessThanOrEqual(dock!.y)
})

type Box = { x: number; y: number; width: number; height: number }

/** Quanto de `a`, cortado na largura da tela, fica embaixo de `b`, em px². */
function coveredArea(a: Box, b: Box, screenWidth: number) {
  const left = Math.max(a.x, 0)
  const right = Math.min(a.x + a.width, screenWidth)
  const width = Math.min(right, b.x + b.width) - Math.max(left, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return Math.max(0, width) * Math.max(0, height)
}

// Spec 8.9: no celular, a raposa e o trenó também aparecem. Eles ficam no quarto de baixo da tela; com o card Dinheiro
// cheio, a página passa da tela, e no fim dela nem o card nem a barra podem ficar por cima deles.
test('no celular, com o card Dinheiro cheio, o fim da Hoje deixa ver a raposa e o trenó', async ({ page }) => {
  await loginAsNewUser(page)
  const now = new Date()
  const today = iso(now)
  const categories: Array<{ id: number; kind: string }> = await (await page.request.get('/api/categories')).json()
  const category = (kind: string) => categories.find((item) => item.kind === kind)?.id
  const post = async (path: string, data: object) => expect((await page.request.post(path, { data })).ok()).toBe(true)
  await post('/api/account-balance', {
    amount_cents: 328_450,
    as_of: iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)),
  })
  for (const description of ['Academia', 'Internet']) {
    await post('/api/recurring', {
      description,
      kind: 'expense',
      amount_cents: 9_990,
      category_id: category('expense'),
      day_of_month: now.getDate(),
      payment_method: 'pix',
      start_month: today.slice(0, 7),
    })
  }
  const entries = [
    ['Mercado', 'expense', 18_754],
    ['Padaria', 'expense', 2_350],
    ['Reembolso do almoço', 'income', 4_500],
  ] as const
  for (const [description, kind, amount_cents] of entries) {
    await post('/api/transactions', {
      description,
      kind,
      amount_cents,
      date: today,
      category_id: category(kind),
      payment_method: 'pix',
    })
  }

  const covers = [
    { appearance: { palette: 'lente', theme_mode: 'escuro' }, scene: 'lente-noite', part: 'fox' },
    { appearance: { palette: 'pb', theme_mode: 'claro' }, scene: 'pb-dia', part: 'sled' },
  ]
  for (const { appearance, scene, part } of covers) {
    expect((await page.request.put('/api/auth/me/aparencia', { data: appearance })).ok()).toBe(true)
    await page.reload()
    await expect(page.locator(`[data-cover='${scene}']`)).toBeAttached()
    await expect(page.getByRole('heading', { name: 'Lançados hoje' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const animal = (await page.locator(`[data-part='${part}']`).boundingBox())!
    const card = (await page.getByRole('region', { name: 'Dinheiro', exact: true }).boundingBox())!
    const dock = (await page.getByRole('navigation', { name: 'Principal' }).boundingBox())!
    const width = page.viewportSize()!.width
    expect(coveredArea(animal, card, width) + coveredArea(animal, dock, width), part).toBe(0)
  }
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
  // Espera os atalhos chegarem ao lugar (a transição de cada um termina em uns 320 ms). As animações da capa da Hoje
  // não acabam nunca: ficam de fora da espera.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          (animation.effect as KeyframeEffect | null)?.target?.closest('[data-cover]'),
      ),
  )
  for (const target of [lens, ...(await page.getByRole('menuitem').all())]) {
    const box = (await target.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
})

test('no celular, tocar na lente põe o campo na barra, e a frase mostra o card acima dela', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAsNewUser(page)
  await navigate(page, 'Lançamentos')
  const lens = page.getByRole('button', { name: 'Criar' })
  await lens.click()
  const field = page.getByRole('textbox', { name: 'Lançar com uma frase' })
  await expect(field).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(0)
  // O campo inteiro (a pílula com o brilho e o botão) e a lente, dentro da tela e com alvo de toque.
  const pill = page.locator('[data-lens-drawer] form')
  for (const target of [pill, lens]) {
    const box = (await target.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  await field.click()
  await field.fill('café 8 reais em dinheiro')
  await field.press('Enter')
  const card = page.getByRole('region', { name: 'Entendi assim' })
  await expect(card).toBeVisible()
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  // A linha da barra (o campo e a lente): o card fica todo acima dela.
  const bar = (await page.locator('[data-lens-drawer] > div').boundingBox())!
  const cardBox = (await card.boundingBox())!
  expect(cardBox.y).toBeGreaterThanOrEqual(0)
  expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(bar.y)
  await expect(card.getByRole('button', { name: 'Salvar' })).toBeVisible()
  for (const button of await card.getByRole('button').all()) {
    const name = (await button.getAttribute('aria-label')) ?? (await button.textContent())
    const box = (await button.boundingBox())!
    expect(box.width, `${name}: largura`).toBeGreaterThanOrEqual(44)
    expect(box.height, `${name}: altura`).toBeGreaterThanOrEqual(44)
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('no celular, na Hoje, a gaveta aberta esconde o campo e o card da página, que voltam quando ela fecha', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAsNewUser(page)
  const main = page.locator('main')
  const pageField = main.getByRole('textbox', { name: 'Lançar com uma frase' })
  await pageField.fill('café 8 reais em dinheiro')
  await pageField.press('Enter')
  const pageCard = main.getByRole('region', { name: 'Entendi assim' })
  await expect(pageCard).toBeVisible()
  await page.getByRole('button', { name: 'Criar' }).click()
  await expect(page.locator('[data-lens-drawer] form')).toBeVisible()
  // Um campo de frase só à vista: o da gaveta.
  await expect(page.getByRole('textbox', { name: 'Lançar com uma frase' })).toHaveCount(1)
  await expect(main.locator('[data-quick-entry]')).toBeHidden()
  await expect(main.locator('section[aria-label="Entendi assim"]')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-lens-drawer]')).toHaveCount(0)
  await expect(pageField).toHaveValue('café 8 reais em dinheiro')
  await expect(pageCard).toBeVisible()
})

test('no celular, voltar de página com a gaveta aberta deixa a pílula atrás do item aceso', async ({ page }) => {
  await loginAsNewUser(page)
  await navigate(page, 'Finanças')
  await page.getByRole('button', { name: 'Criar' }).click()
  await expect(page.locator('[data-lens-drawer] form')).toBeVisible()
  // O voltar do Android, com a gaveta aberta: a troca de página fecha a gaveta, e a barra volta já na página nova.
  await page.goBack()
  await expect(page.locator('main')).toHaveAttribute('data-route', '/')
  const dock = page.getByRole('navigation', { name: 'Principal' })
  const behindLit = async () => {
    const pill = await dock.locator('[data-pill]').boundingBox()
    const item = await dock.locator('[aria-current="page"]').boundingBox()
    return pill !== null && item !== null && Math.abs(pill.x - item.x) < 1 && Math.abs(pill.width - item.width) < 1
  }
  await expect.poll(behindLit).toBe(true)
})

test('no celular pequeno (360 × 640), o Salvar do card cheio da gaveta fica inteiro à vista', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await loginAsNewUser(page)
  await navigate(page, 'Lançamentos')
  await page.getByRole('button', { name: 'Criar' }).click()
  const field = page.getByRole('textbox', { name: 'Lançar com uma frase' })
  await field.click()
  await field.fill('tênis 300 em 3x no débito')
  await field.press('Enter')
  const save = page.getByRole('region', { name: 'Entendi assim' }).getByRole('button', { name: 'Salvar' })
  await expect(save).toBeAttached()
  // A caixa acima da barra rola (o card cheio passa da metade da tela), e a fileira dos botões fica presa embaixo dela.
  const scroller = page.locator('[data-lens-drawer] .overflow-y-auto')
  expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  const inside = async () => {
    const box = await scroller.boundingBox()
    const button = await save.boundingBox()
    return box !== null && button !== null && button.y >= box.y && button.y + button.height <= box.y + box.height + 0.5
  }
  await expect.poll(inside).toBe(true)
})

type WithKeyboard = Window & { openKeyboard: (height: number) => void }
/** A voz falsa do segurar: o teste manda a frase final quando quer. */
type FinishSpeech = Window & { finishSpeech: () => void }

// Spec 8.5: com o teclado aberto, a gaveta sobe o que ele tira de baixo. O teclado, de mentira: a área visível
// (visualViewport) encolhe por baixo, como no Chrome do Android, e avisa com o resize. O aparelho de verdade fica
// com o dono (spec 12); aqui, a conta e o CSS que levam a medida até a barra.
test('no celular, com o teclado aberto, o campo da gaveta sobe acima dele', async ({ page }) => {
  await page.addInitScript(() => {
    let keyboard = 0
    const viewport = new EventTarget()
    Object.defineProperties(viewport, {
      width: { get: () => window.innerWidth },
      height: { get: () => window.innerHeight - keyboard },
      offsetTop: { value: 0 },
      offsetLeft: { value: 0 },
      scale: { value: 1 },
    })
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
    ;(window as WithKeyboard).openKeyboard = (height) => {
      keyboard = height
      viewport.dispatchEvent(new Event('resize'))
    }
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAsNewUser(page)
  await navigate(page, 'Lançamentos')
  await page.getByRole('button', { name: 'Criar' }).click()
  const pill = page.locator('[data-lens-drawer] form')
  await expect(pill).toBeVisible()
  const bottom = async () => {
    const box = (await pill.boundingBox())!
    return Math.round(box.y + box.height)
  }
  const resting = await bottom()
  await page.evaluate(() => (window as WithKeyboard).openKeyboard(300))
  await expect.poll(bottom).toBe(resting - 300)
  await page.evaluate(() => (window as WithKeyboard).openKeyboard(0))
  await expect.poll(bottom).toBe(resting)
})

test('no celular, segurar a lente ouve e mostra o card', async ({ page }) => {
  // A voz do navegador, de mentira: começa 50 ms depois do start() e manda a frase parcial em 300 ms. A final, com o
  // fim da escuta, só quando o teste chama finishSpeech(), depois de ver o "ouvindo": numa máquina lenta, a frase não
  // chega antes da conferência. O aviso da primeira vez já foi aceito pela conta, logo depois do login.
  await page.addInitScript(() => {
    const result = (transcript: string, isFinal: boolean) => ({
      resultIndex: 0,
      results: [Object.assign([{ transcript }], { isFinal })],
    })
    class FakeRecognition {
      lang = ''
      interimResults = false
      continuous = true
      maxAlternatives = 0
      onstart: (() => void) | null = null
      onresult: ((event: ReturnType<typeof result>) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() {
        setTimeout(() => this.onstart?.(), 50)
        setTimeout(() => this.onresult?.(result('gastei 32', false)), 300)
        ;(window as FinishSpeech).finishSpeech = () => {
          this.onresult?.(result('gastei 32 no almoço', true))
          this.onend?.()
        }
      }
      stop() {}
      abort() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: FakeRecognition, configurable: true })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  const username = await loginAsNewUser(page)
  // O aviso é lido quando a escuta começa: guardado agora, já vale para o segurar logo abaixo.
  await page.evaluate((account) => localStorage.setItem('moneylens:voz-aviso', JSON.stringify([account])), username)
  await navigate(page, 'Lançamentos')
  const box = (await page.getByRole('button', { name: 'Criar' }).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(600)
  await page.mouse.up()
  await expect(page.getByText('ouvindo', { exact: true }).first()).toBeVisible()
  await page.evaluate(() => (window as FinishSpeech).finishSpeech())
  const card = page.getByRole('region', { name: 'Entendi assim' })
  await expect(card).toBeVisible()
  await expect(card.getByRole('button', { name: 'Valor: R$ 32,00' })).toBeVisible()
  await expect(page.getByRole('menuitem')).toHaveCount(0)
})

for (const path of [
  '/',
  '/financas',
  '/lancamentos',
  // Fora do mês atual, a pílula ganha o "Mês atual": é a barra do topo mais larga.
  '/lancamentos?mes=2020-09',
  '/planejamento',
  '/fixas',
  '/cartoes',
  '/faturas',
  '/metas',
  '/categorias',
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
  const row = transactionRow(page, reserve)
  await expect(row.getByText('R$ 300,00')).toBeInViewport({ ratio: 1 })
  await expect(row.getByRole('button', { name: `Excluir ${reserve}` })).toBeInViewport({ ratio: 1 })
  // Na lista por dia, editar e excluir têm o alvo de toque de 44 × 44.
  for (const name of [`Editar ${reserve}`, `Excluir ${reserve}`]) {
    const box = (await row.getByRole('button', { name }).boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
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

test('no celular de 360 × 740, o Ver previsão do Resumo leva à seção Previsão', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await login(page)
  await page.goto('/financas')
  await page.getByRole('link', { name: 'Ver previsão' }).click()
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).hash).toBe('/planejamento#previsao')
  const heading = page.getByRole('heading', { level: 2, name: 'Previsão' })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport()
})

test('no celular de 360 × 740, chegando pelo endereço antigo /previsao, o título da Previsão fica no alto da tela, logo abaixo da barra', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await loginAsNewUser(page)
  // Quatro tetos deixam a seção Tetos mais alta que a tela: ao abrir, a Previsão começa abaixo da barra de baixo.
  const categories: Array<{ id: number; kind: string }> = await (await page.request.get('/api/categories')).json()
  for (const category of categories.filter((item) => item.kind === 'expense').slice(0, 4)) {
    const created = await page.request.post('/api/limits', { data: { category_id: category.id, amount_cents: 20_000 } })
    expect(created.ok()).toBe(true)
  }
  await page.goto('/previsao')
  const heading = page.getByRole('heading', { level: 2, name: 'Previsão' })
  await expect(heading).toBeFocused()
  // A seção vai para o alto da tela (o `start` para na margem da barra do topo), não para o meio, como o foco faria.
  const barTop = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop))
  await expect.poll(async () => Math.abs((await heading.boundingBox())!.y - barTop)).toBeLessThanOrEqual(8)
})

test('no celular de 360 px, o total do dia fica inteiro numa linha: "saiu" não se separa do valor', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await loginAsNewUser(page)
  // Um mês passado, só desta conta: o dia de nome mais comprido ("Segunda-feira, 29 de setembro") com um valor de 5
  // dígitos, que no celular de 360 px não cabe na mesma linha do nome.
  const created = await page.request.post('/api/transactions', {
    data: {
      description: unique('Notebook'),
      kind: 'expense',
      amount_cents: 1_253_499,
      date: '2025-09-29',
      category_id: await expenseCategory(page),
      payment_method: 'pix',
    },
  })
  expect(created.ok()).toBe(true)
  await page.goto('/lancamentos?mes=2025-09')
  const day = page.getByRole('region', { name: 'Segunda-feira, 29 de setembro' })
  await expect(day).toContainText('saiu R$ 12.534,99')
  const total = day.locator('span').filter({ hasText: /^saiu/ }).first()
  // A palavra e o valor na mesma linha: o topo de "saiu" é o topo do valor.
  const tops = await total.evaluate((node) => {
    const word = document.createRange()
    word.setStart(node.firstChild!, 0)
    word.setEnd(node.firstChild!, 'saiu'.length)
    return [word.getBoundingClientRect().top, node.lastElementChild!.getBoundingClientRect().top].map(Math.round)
  })
  expect(tops[0]).toBe(tops[1])
})
