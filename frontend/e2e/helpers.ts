import os from 'node:os'
import path from 'node:path'

import { expect, type Locator, type Page } from '@playwright/test'

export const USERNAME = 'teste'
export const PASSWORD = 'senha-de-teste-123'

/** A saudação da Hoje, que abre depois de entrar: "Boa tarde, Teste". */
const GREETING = /^(Bom dia|Boa tarde|Boa noite), /

export async function login(page: Page) {
  await page.goto('/')
  await page.getByLabel('Usuário').fill(USERNAME)
  // exact: o botão do olho, "Mostrar senha", também tem "senha" no nome.
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite), Teste$/ })).toBeVisible()
}

const DOCK_ITEMS = new Set(['Hoje', 'Finanças', 'Metas'])
const ACCOUNT_MENU_ITEMS = new Set(['Categorias', 'Configurações', 'Usuários'])

/**
 * Vai a uma página como a pessoa iria: Hoje, Finanças e Metas pela barra de baixo; Configurações e Usuários pelo menu
 * da conta; o resto pela barra de abas de Finanças (passando antes por Finanças quando as abas não estão na tela).
 * Procurar o link dentro de cada barra evita outros links da página com nomes parecidos.
 */
export async function navigate(page: Page, label: string) {
  const dock = page.getByRole('navigation', { name: 'Principal' })
  // Um diálogo ou menu ainda fechando deixa o resto da tela escondido do leitor de tela (e dos getByRole): espera a
  // barra voltar antes de procurar o link.
  await expect(dock).toBeVisible()
  let link: Locator
  if (DOCK_ITEMS.has(label)) link = dock.getByRole('link', { name: label, exact: true })
  else if (ACCOUNT_MENU_ITEMS.has(label)) {
    await page.getByRole('button', { name: 'Menu da conta' }).click()
    link = page.getByRole('menuitem', { name: label, exact: true })
  } else {
    const tabs = page.getByRole('navigation', { name: 'Finanças' })
    if (!(await tabs.isVisible())) await navigate(page, 'Finanças')
    link = tabs.getByRole('link', { name: label, exact: true })
  }
  const target = new URL((await link.getAttribute('href')) ?? '/', 'http://app').pathname
  await link.click()
  // Espera a troca de rota terminar: sem isso, um botão de mesmo nome na página anterior (ex.: "Novo lançamento"
  // na Hoje) ainda pode receber o próximo clique. A URL muda na hora, mas a página antiga fica na tela até o
  // código da nova chegar (as páginas carregam sob demanda); o <main> diz qual rota está de fato aparecendo.
  await expect.poll(() => new URL(page.url()).pathname).toBe(target)
  await expect(page.locator('main')).toHaveAttribute('data-route', target)
}

/** A linha de um lançamento na lista por dia de Lançamentos (cada dia é uma lista; cada lançamento, um item). */
export function transactionRow(page: Page, text: string): Locator {
  return page.getByRole('main').getByRole('listitem').filter({ hasText: text })
}

/** As importações não têm aba: abrem pelo "Importar fatura" de Lançamentos. */
export async function openImports(page: Page) {
  await navigate(page, 'Lançamentos')
  await page.getByRole('link', { name: 'Importar fatura' }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/faturas')
  await expect(page.locator('main')).toHaveAttribute('data-route', '/faturas')
}

/** Nome único por execução, para os testes não colidirem no mesmo banco. */
export function unique(prefix: string) {
  return `${prefix} ${Math.random().toString(36).slice(2, 7)}`
}

export function monthParam(offset = 0) {
  const now = new Date()
  const month = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  return `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`
}

export async function createTransaction(page: Page, description: string, amount: string, category: string) {
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Descrição').fill(description)
  await form.getByLabel('Valor').fill(amount)
  await form.getByLabel('Categoria').selectOption({ label: category })
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Lançamento salvo.').first()).toBeVisible()
}

/** Fatura sintética com senha, gerada pelo backend em e2e/global-setup.ts (nenhum dado real). */
export const INVOICE_PASSWORD = '1234'
export const INVOICE_PDF = path.join(os.tmpdir(), 'financeiro-e2e', 'fatura-sintetica.pdf')
/** Extrato sintético (Nubank), gerado pelo backend em e2e/global-setup.ts (nenhum dado real). */
export const STATEMENT_PDF = path.join(os.tmpdir(), 'financeiro-e2e', 'extrato-sintetico.pdf')

export async function createCard(page: Page, name: string) {
  await navigate(page, 'Cartões')
  await page.getByRole('button', { name: 'Novo cartão' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Nome do cartão').fill(name)
  await form.getByLabel('Limite').fill('3.000,00')
  await form.getByLabel('Dia do fechamento').fill('5')
  await form.getByLabel('Dia do vencimento').fill('12')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Cartão cadastrado.')).toBeVisible()
}

const pad = (value: number) => String(value).padStart(2, '0')

/**
 * "AAAA-MM-DD" no fuso local, que nos testes é o mesmo do navegador e do servidor (playwright.config.ts). Nunca use
 * toISOString(): ele sai em UTC, e das 21h à meia-noite o "hoje" viraria amanhã.
 */
export const iso = (day: Date) => `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`

export async function expenseCategory(page: Page): Promise<number> {
  const categories: Array<{ id: number; kind: string }> = await (await page.request.get('/api/categories')).json()
  const expense = categories.find((category) => category.kind === 'expense')
  if (!expense) throw new Error('Sem categoria de despesa no banco de teste.')
  return expense.id
}

export async function openBell(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: 'Avisos' }).click()
  return page.getByRole('dialog')
}

/** Sai pelo menu da conta, no avatar da barra do topo. */
export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Menu da conta' }).click()
  await page.getByRole('menuitem', { name: 'Sair' }).click()
}

/**
 * Entra como uma pessoa nova, convidada agora pelo admin: o saldo e os avisos dela não mexem nos dos outros testes.
 * Sem nome, ganha um sorteado.
 */
export async function loginAsNewUser(
  page: Page,
  username = `pessoa${Math.random().toString(36).slice(2, 7)}`,
): Promise<string> {
  await login(page)
  const invite = await page.request.post('/api/admin/users', { data: { username } })
  expect(invite.ok()).toBe(true)
  const { code } = (await invite.json()) as { code: string }
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true)
  const activated = await page.request.post('/api/auth/activate', {
    data: { username, code, password: 'senha-da-pessoa-123' },
  })
  expect(activated.ok()).toBe(true)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: GREETING })).toBeVisible()
  return username
}

/**
 * Roda na página: se o elemento está atrás da barra do topo (presa) ou da barra flutuante de baixo, o nome dele e onde
 * ele fica; se não, null. Um elemento de dentro de uma das barras não conta.
 */
function behindBars(node: Element | null): string | null {
  if (!(node instanceof HTMLElement) || node === document.body) return null
  const topBar = Array.from(document.querySelectorAll('header')).find(
    (header) => getComputedStyle(header).position === 'sticky',
  )
  const dock = document.querySelector('nav[aria-label="Principal"]')?.parentElement
  const bars = [topBar, dock].filter((bar): bar is HTMLElement => bar instanceof HTMLElement)
  if (bars.some((bar) => bar.contains(node))) return null
  const box = node.getBoundingClientRect()
  const behind = bars.some((bar) => {
    const area = bar.getBoundingClientRect()
    return box.left < area.right && box.right > area.left && box.top < area.bottom && box.bottom > area.top
  })
  const name = node.getAttribute('aria-label') ?? node.textContent?.trim().slice(0, 30)
  return behind ? `${name} (${Math.round(box.top)}–${Math.round(box.bottom)})` : null
}

/**
 * Passa o foco pela página com Tab e volta com Shift+Tab. Devolve os elementos que, ao receber o foco, ficaram atrás
 * da barra do topo (presa) ou da barra flutuante: a pessoa que navega pelo teclado não veria onde está.
 */
export async function focusCoveredByBars(page: Page, presses = 40): Promise<string[]> {
  // Uma janela ainda fechando teria os botões dela na frente do Tab: começa sem janela na tela.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const covered: string[] = []
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < presses; i++) {
      await page.keyboard.press(key)
      const focused = await page.evaluateHandle(() => document.activeElement)
      const hit = await focused.evaluate(behindBars)
      await focused.dispose()
      if (hit) covered.push(`${key}: ${hit}`)
    }
  }
  return covered
}

/** Os elementos que não aparecem inteiros na janela, ou que ficam atrás de uma das barras: o nome de cada um e onde. */
export async function hiddenByBars(targets: Locator[]): Promise<string[]> {
  const hidden: string[] = []
  for (const target of targets) {
    const box = await target.boundingBox()
    const view = target.page().viewportSize()
    const inside = box && view && box.y >= 0 && box.y + box.height <= view.height
    const hit = inside ? await target.evaluate(behindBars) : `${await target.textContent()} (fora da janela)`
    if (hit) hidden.push(hit)
  }
  return hidden
}

/**
 * Onde um toque acerta o alvo: a altura e a largura que ele toma, contadas pelo meio dele (o ::after de um link conta,
 * porque o toque nele cai no próprio link), e os pontos da borda do próprio desenho que caem em outro elemento, de 4
 * em 4 px. Um alvo esticado para além do desenho não pode tomar o toque do vizinho: `lost` fica vazio.
 */
export async function touchArea(target: Locator) {
  return target.evaluate((node) => {
    node.scrollIntoView({ block: 'center', behavior: 'instant' })
    const box = node.getBoundingClientRect()
    const hits = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y)
      return hit !== null && node.contains(hit)
    }
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
    let [top, bottom, left, right] = [y, y, x, x]
    while (hits(x, top - 1)) top -= 1
    while (hits(x, bottom + 1)) bottom += 1
    while (hits(left - 1, y)) left -= 1
    while (hits(right + 1, y)) right += 1
    // O toque segue a borda arredondada: um ponto no canto, fora da curva, já não é do alvo. A borda conta de onde a
    // curva acaba.
    const style = getComputedStyle(node)
    const corners = [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomLeftRadius,
      style.borderBottomRightRadius,
    ]
    const radius = Math.min(Math.max(...corners.map((value) => parseFloat(value) || 0)), box.width / 2, box.height / 2)
    const lost: string[] = []
    for (let px = box.left + Math.max(radius, 1); px <= box.right - Math.max(radius, 1); px += 4) {
      if (!hits(px, box.top + 1)) lost.push(`topo, ${Math.round(px - box.left)} px`)
      if (!hits(px, box.bottom - 1)) lost.push(`base, ${Math.round(px - box.left)} px`)
    }
    for (let py = box.top + Math.max(radius, 1); py <= box.bottom - Math.max(radius, 1); py += 4) {
      if (!hits(box.left + 1, py)) lost.push(`esquerda, ${Math.round(py - box.top)} px`)
      if (!hits(box.right - 1, py)) lost.push(`direita, ${Math.round(py - box.top)} px`)
    }
    const span = (from: number, to: number) => Math.round(to - from + 1)
    return { height: hits(x, y) ? span(top, bottom) : 0, width: hits(x, y) ? span(left, right) : 0, lost }
  })
}
