import { expect, type Locator, test } from '@playwright/test'

import {
  createTransaction,
  focusCoveredByBars,
  login,
  loginAsNewUser,
  navigate,
  openImports,
  transactionRow,
  unique,
} from './helpers'

/** A pílula fica na posição e na largura do item aceso (a fonte que chega depois faz a linha medir de novo). */
async function pillOnTopOf(pill: Locator, item: Locator) {
  const [a, b] = [(await pill.boundingBox())!, (await item.boundingBox())!]
  return Math.abs(a.x - b.x) < 1 && Math.abs(a.width - b.width) < 1
}

test('o olho esconde os valores e lembra ao recarregar', async ({ page }) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  const description = unique('Olho')
  await createTransaction(page, description, '987,65', '🍽️ Comida fora')
  const row = transactionRow(page, description)
  await expect(row.getByText('R$ 987,65')).toBeVisible()

  const top = page.getByRole('banner')
  await top.getByRole('button', { name: 'Ocultar valores' }).click()
  await expect(row.getByText('R$ 987,65')).toHaveCount(0)
  await expect(row.getByText('R$ •••••')).toBeVisible()

  await page.reload()
  await expect(transactionRow(page, description).getByText('R$ •••••')).toBeVisible()
  await expect(page.getByText('R$ 987,65')).toHaveCount(0)

  await top.getByRole('button', { name: 'Mostrar valores' }).click()
  await expect(transactionRow(page, description).getByText('R$ 987,65')).toBeVisible()
})

test('o fim de uma página longa fica acima da barra', async ({ page }) => {
  await login(page)
  await navigate(page, 'Categorias')
  // A lista chega depois da troca de rota: rolar antes dela deixaria o fim da página mais para baixo.
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = await page.locator('main').getByRole('button').last().boundingBox()
  const dock = await page.getByRole('navigation', { name: 'Principal' }).boundingBox()
  expect(last!.y + last!.height).toBeLessThanOrEqual(dock!.y)
})

test('numa janela baixa, o foco do teclado nunca fica atrás das barras', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 })
  await login(page)
  await openImports(page)
  expect(await focusCoveredByBars(page)).toEqual([])
})

test('a barra tem Hoje, Finanças e Metas, e Finanças acende nas abas', async ({ page }) => {
  await login(page)
  const dock = page.getByRole('navigation', { name: 'Principal' })
  await expect(dock.getByRole('link')).toHaveCount(3)
  for (const name of ['Hoje', 'Finanças', 'Metas'])
    await expect(dock.getByRole('link', { name, exact: true })).toBeVisible()
  await expect(dock.getByRole('button', { name: 'Mais' })).toHaveCount(0)
  await page.goto('/lancamentos')
  await expect(dock.getByRole('link', { name: 'Finanças', exact: true })).toHaveAttribute('aria-current', 'page')
  const tabs = page.getByRole('navigation', { name: 'Finanças' })
  await expect(tabs.getByRole('link', { name: 'Lançamentos', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('a pílula desliza até Finanças ao abrir Lançamentos e some em Configurações', async ({ page }) => {
  await login(page)
  const dock = page.getByRole('navigation', { name: 'Principal' })
  const pill = dock.locator('[data-pill]')
  await expect.poll(() => pillOnTopOf(pill, dock.getByRole('link', { name: 'Hoje', exact: true }))).toBe(true)
  await navigate(page, 'Lançamentos')
  await expect.poll(() => pillOnTopOf(pill, dock.getByRole('link', { name: 'Finanças', exact: true }))).toBe(true)
  await navigate(page, 'Configurações')
  await expect(pill).toBeHidden()
})

test('a pílula das abas desliza até Planejamento e os nomes trocam', async ({ page }) => {
  await login(page)
  await page.goto('/financas')
  const tabs = page.getByRole('navigation', { name: 'Finanças' })
  const pill = tabs.locator('[data-pill]')
  const tab = (name: string) => tabs.getByRole('link', { name, exact: true })
  // O nome que abre e fecha: com a aba fechada, ele tem largura zero.
  const nameWidth = async (name: string) => (await tab(name).locator('span').first().boundingBox())!.width
  await expect.poll(() => pillOnTopOf(pill, tab('Resumo'))).toBe(true)
  await tab('Planejamento').click()
  await expect.poll(() => pillOnTopOf(pill, tab('Planejamento'))).toBe(true)
  await expect(tab('Resumo').locator('[data-open]')).toHaveCount(0)
  await expect(tab('Planejamento').locator('[data-open]')).toHaveCount(1)
  await expect.poll(() => nameWidth('Resumo')).toBe(0)
  await expect.poll(() => nameWidth('Planejamento')).toBeGreaterThan(20)
})

// Um clique de verdade segura o botão por um instante, e ele encolhe (motion-press). A medida do nome não pode pegar
// esse encolhimento: se pegar, a barra mede de novo no meio da troca, e a pílula pula para o fim sem andar.
test('com um clique demorado, a pílula desliza até Finanças sem pular', async ({ page }) => {
  await login(page)
  await page.waitForLoadState('networkidle')
  const finance = page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Finanças', exact: true })
  const box = (await finance.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  // A cada quadro, durante 700 ms: a pílula está com a transição?
  const frames = page.evaluate(
    () =>
      new Promise<boolean[]>((resolve) => {
        const pill = document.querySelector('[data-pill]')!
        const seen: boolean[] = []
        const start = performance.now()
        const frame = () => {
          seen.push(pill.className.includes('transition-'))
          if (performance.now() - start < 700) requestAnimationFrame(frame)
          else resolve(seen)
        }
        requestAnimationFrame(frame)
      }),
  )
  await page.mouse.down()
  await page.waitForTimeout(100)
  await page.mouse.up()
  await expect(page).toHaveURL(/\/financas$/)
  const seen = await frames
  const first = seen.indexOf(true)
  expect(first).toBeGreaterThanOrEqual(0)
  // Depois que a troca começa, nenhum quadro sem a transição até o fim da amostra.
  expect(seen.slice(first).every(Boolean)).toBe(true)
})

test('as abas de Finanças levam o mês entre Resumo, Lançamentos e Planejamento', async ({ page }) => {
  await login(page)
  const where = () => {
    const url = new URL(page.url())
    return url.pathname + url.search
  }
  await page.goto('/lancamentos?mes=2026-10')
  const tabs = page.getByRole('navigation', { name: 'Finanças' })
  await tabs.getByRole('link', { name: 'Planejamento', exact: true }).click()
  await expect.poll(where).toBe('/planejamento?mes=2026-10')
  await tabs.getByRole('link', { name: 'Resumo', exact: true }).click()
  await expect.poll(where).toBe('/financas?mes=2026-10')
  await expect(page.getByRole('heading', { level: 1, name: 'Resumo' })).toBeVisible()
  await tabs.getByRole('link', { name: 'Cartões', exact: true }).click()
  await expect.poll(where).toBe('/cartoes')
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Hoje', exact: true }).click()
  await expect.poll(where).toBe('/')
})

test('o endereço antigo /?mes= abre a Hoje', async ({ page }) => {
  await login(page)
  await page.goto('/?mes=2026-10')
  await expect(page.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite), Teste$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mês anterior' })).toHaveCount(0)
})

test('a lente leva cada atalho ao lugar certo', async ({ page }) => {
  // Uma pessoa nova, sem cartão: o leque tem os 4 atalhos (com cartão, o computador ganha o Pagar fatura).
  await loginAsNewUser(page)
  const lens = page.getByRole('button', { name: 'Criar' })
  const path = () => new URL(page.url()).pathname

  await lens.click()
  await expect(page.getByRole('menuitem')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  await expect(lens).toBeFocused()

  await lens.click()
  await page.getByRole('menuitem', { name: 'Meta' }).click()
  await expect.poll(path).toBe('/metas')
  await expect(page.getByRole('dialog', { name: 'Nova meta' })).toBeVisible()
  expect(page.url()).not.toContain('nova')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Metas' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await lens.click()
  await page.getByRole('menuitem', { name: 'Lançamento' }).click()
  await expect(page.getByRole('dialog', { name: 'Novo lançamento' })).toBeVisible()
  expect(path()).toBe('/metas')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await lens.click()
  await page.getByRole('menuitem', { name: 'Fixa' }).click()
  await expect.poll(path).toBe('/fixas')
  await expect(page.getByRole('dialog', { name: 'Nova fixa' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await lens.click()
  await page.getByRole('menuitem', { name: 'Importar' }).click()
  await expect.poll(path).toBe('/faturas')
})

// Review Focus 2: "sem clique" de verdade, não só fora da árvore de acessibilidade.
test('com a janela aberta, a barra flutuante e a lente ficam atrás do véu: o clique não chega nelas', async ({
  page,
}) => {
  await login(page)
  await navigate(page, 'Resumo')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  await expect(page.getByRole('dialog', { name: 'Novo lançamento' })).toBeVisible()
  for (const selector of ['button[aria-label="Criar"]', 'nav[aria-label="Principal"] a']) {
    const box = (await page.locator(selector).first().boundingBox())!
    const reached = await page.evaluate(
      ({ x, y, target }) => Boolean(document.elementFromPoint(x, y)?.closest(target)),
      { x: box.x + box.width / 2, y: box.y + box.height / 2, target: selector },
    )
    expect(reached, selector).toBe(false)
  }
})

test('o aviso rápido não cobre a pílula do mês: logo depois de salvar, o Próximo mês responde', async ({ page }) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  await createTransaction(page, unique('Aviso'), '12,34', '🍽️ Comida fora') // espera o "Lançamento salvo."
  const before = new URL(page.url()).searchParams.get('mes')
  // Com o aviso por cima, o clique não chega no botão (e o aviso não some com o mouse em cima dele).
  await page.getByRole('button', { name: 'Próximo mês' }).click({ timeout: 3000 })
  await expect.poll(() => new URL(page.url()).searchParams.get('mes')).not.toBe(before)
})

test('o aviso rápido não cobre as abas de Finanças: logo depois de salvar, a aba Planejamento responde', async ({
  page,
}) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  await createTransaction(page, unique('Aviso'), '12,34', '🍽️ Comida fora') // espera o "Lançamento salvo."
  // Com o aviso por cima, o clique não chega na aba (e o aviso não some com o mouse em cima dele).
  const tabs = page.getByRole('navigation', { name: 'Finanças' })
  const bar = (await tabs.boundingBox())!
  // O aviso entra descendo do alto: a conta vale para onde ele para.
  const toast = page.locator('[data-sonner-toast]').first()
  await expect.poll(async () => (await toast.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(bar.y + bar.height)
  await tabs.getByRole('link', { name: 'Planejamento', exact: true }).click({ timeout: 3000 })
  await expect.poll(() => new URL(page.url()).pathname).toBe('/planejamento')
})

test('com a janela aberta, a lente fica fora do alcance', async ({ page }) => {
  await login(page)
  await navigate(page, 'Resumo')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  await expect(page.getByRole('dialog', { name: 'Novo lançamento' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Criar' })).toHaveCount(0)
})

test('o endereço antigo /tetos?mes=2026-10 abre o Planejamento nos tetos', async ({ page }) => {
  await login(page)
  await page.goto('/tetos?mes=2026-10')
  const where = () => {
    const url = new URL(page.url())
    return url.pathname + url.search + url.hash
  }
  await expect.poll(where).toBe('/planejamento?mes=2026-10#tetos')
  const heading = page.getByRole('heading', { level: 2, name: 'Tetos' })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport()
  // Aberto sem toque, o foco pelo código conta como visível no Chrome: o título não ganha o anel, como pede o plano.
  await expect(heading).toHaveCSS('outline-style', 'none')
})

// No Voltar e no Avançar, o próprio navegador vai ao # da entrada: com o id do # no título (que recebe o foco), ele foca
// o título; com o id na <section>, ele tirava o foco que a chegada tinha dado ao título, e o foco caía no body.
test('voltando ao Planejamento pelo Voltar, o foco fica no título da seção do #', async ({ page }) => {
  await loginAsNewUser(page)
  await navigate(page, 'Resumo')
  await page.getByRole('link', { name: 'Ver previsão' }).click()
  const heading = page.getByRole('heading', { level: 2, name: 'Previsão' })
  await expect(heading).toBeFocused()
  await navigate(page, 'Lançamentos')
  await page.goBack()
  await expect.poll(() => new URL(page.url()).hash).toBe('#previsao')
  await expect(heading).toBeFocused()
  // O navegador pode tirar o foco um pouco depois da chegada: ele tem de continuar no título.
  await page.waitForTimeout(500)
  await expect(heading).toBeFocused()
})

// O favorito antigo abre a página no alto: sem tetos, o título da Previsão fica à vista, mas no pé da tela, com a seção
// inteira abaixo da dobra. A seção tem de ir para o alto, logo abaixo da barra.
test('no computador, o endereço antigo /previsao leva a seção Previsão ao alto da tela', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await loginAsNewUser(page)
  await page.goto('/previsao')
  const heading = page.getByRole('heading', { level: 2, name: 'Previsão' })
  await expect(heading).toBeFocused()
  const barTop = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop))
  await expect.poll(async () => Math.abs((await heading.boundingBox())!.y - barTop)).toBeLessThanOrEqual(8)
})

test('o Importar fatura de Lançamentos abre as importações com a aba Lançamentos acesa', async ({ page }) => {
  await login(page)
  await openImports(page)
  const tabs = page.getByRole('navigation', { name: 'Finanças' })
  await expect(tabs.getByRole('link', { name: 'Lançamentos', exact: true })).toHaveAttribute('aria-current', 'page')
})
