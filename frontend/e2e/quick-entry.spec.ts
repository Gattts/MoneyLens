import { expect, type Page, test } from '@playwright/test'

import { loginAsNewUser, navigate, transactionRow } from './helpers'

// A frase é lida pelo servidor de verdade, com as regras padrão de quem acaba de entrar ("UBER" vai para Transporte)
// e o histórico da própria pessoa. Cada teste entra como uma pessoa nova.

const field = (page: Page) => page.getByRole('textbox', { name: 'Lançar com uma frase' })
const understood = (page: Page) => page.getByRole('region', { name: 'Entendi assim' })
const piece = (page: Page, name: string) => understood(page).getByRole('button', { name, exact: true })

async function send(page: Page, phrase: string) {
  await field(page).fill(phrase)
  await field(page).press('Enter')
}

test('lançar com uma frase na Hoje: ler, conferir, corrigir e salvar', async ({ page }) => {
  await loginAsNewUser(page)

  await send(page, 'uber 23,90 no pix')
  await expect(piece(page, 'Valor: R$ 23,90')).toBeVisible()
  await expect(piece(page, 'Categoria: 🚗 Transporte')).toBeVisible()
  await expect(piece(page, 'Pagamento: Pix')).toBeVisible()

  await understood(page).getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Lançamento salvo.')).toBeVisible()
  await expect(understood(page)).toHaveCount(0)
  await expect(field(page)).toHaveValue('')
  await expect(field(page)).toBeFocused()
  await navigate(page, 'Lançamentos')
  await expect(transactionRow(page, 'Uber')).toHaveCount(1)

  // Sem histórico nem regra para "almoço", a categoria fica para a pessoa escolher.
  await navigate(page, 'Hoje')
  await send(page, 'gastei 32 no almoço')
  await expect(piece(page, 'Categoria: Escolha a categoria')).toBeVisible()
  const save = understood(page).getByRole('button', { name: 'Salvar' })
  await expect(save).toBeDisabled()
  await piece(page, 'Categoria: Escolha a categoria').click()
  await page
    .getByRole('dialog', { name: 'Categoria', exact: true })
    .getByRole('button', { name: '🍽️ Comida fora', exact: true })
    .click()
  await expect(piece(page, 'Categoria: 🍽️ Comida fora')).toBeVisible()
  await expect(save).toBeEnabled()

  await understood(page).getByRole('button', { name: 'Corrigir' }).click()
  const dialog = page.getByRole('dialog', { name: 'Novo lançamento' })
  await expect(dialog.getByLabel('Descrição')).toHaveValue('Almoço')
  await expect(dialog.getByLabel('Valor')).toHaveValue('32,00')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(field(page)).toHaveValue('gastei 32 no almoço')
  // Cancelada a janela, o card volta como estava, com a categoria escolhida, e o foco no Corrigir.
  await expect(piece(page, 'Categoria: 🍽️ Comida fora')).toBeVisible()
  await expect(understood(page).getByRole('button', { name: 'Corrigir' })).toBeFocused()
})

// Spec 8.11, como o teste do foco da Hoje: o contorno sai sólido, afastado da pílula e na cor do texto da coluna.
test('o foco do teclado no campo de frase aparece por cima da capa', async ({ page }) => {
  await loginAsNewUser(page)
  const form = page.locator('[data-quick-entry]')
  // Pelo teclado, para valer o :focus-visible.
  await field(page).focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(field(page)).toBeFocused()
  const outline = () =>
    form.evaluate((node) => {
      const style = getComputedStyle(node)
      return {
        style: style.outlineStyle,
        width: Number.parseFloat(style.outlineWidth),
        offset: Number.parseFloat(style.outlineOffset),
        color: style.outlineColor,
      }
    })
  const text = await page.locator('.today-column').evaluate((node) => getComputedStyle(node).color)
  await expect.poll(outline).toMatchObject({ style: 'solid', color: text })
  const { width, offset } = await outline()
  expect(width).toBeGreaterThanOrEqual(2)
  expect(offset).toBeGreaterThanOrEqual(2)
})
