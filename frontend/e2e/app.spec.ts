import { expect, test } from '@playwright/test'

import {
  createTransaction,
  login,
  logout,
  monthParam,
  navigate,
  PASSWORD,
  transactionRow,
  unique,
  USERNAME,
} from './helpers'

test('login: senha errada mostra o motivo e a certa abre a Hoje', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Usuário').fill(USERNAME)
  await page.getByLabel('Senha', { exact: true }).fill('senha-errada')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('alert')).toHaveText('Usuário ou senha incorretos.')
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite), Teste$/ })).toBeVisible()
})

test('compra parcelada no cartão aparece na lista, na fatura e no limite', async ({ page }) => {
  await login(page)
  const cardName = unique('Cartão')
  await navigate(page, 'Cartões')
  await page.getByRole('button', { name: 'Novo cartão' }).first().click()
  const cardForm = page.getByRole('dialog')
  await cardForm.getByLabel('Nome do cartão').fill(cardName)
  await cardForm.getByLabel('Limite').fill('3.000,00')
  await cardForm.getByLabel('Dia do fechamento').fill('10')
  await cardForm.getByLabel('Dia do vencimento').fill('17')
  await cardForm.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Cartão cadastrado.')).toBeVisible()

  await navigate(page, 'Lançamentos')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  const form = page.getByRole('dialog')
  const description = unique('Notebook')
  await form.getByLabel('Descrição').fill(description)
  await form.getByLabel('Valor').fill('1.200,00')
  await form.getByLabel('Categoria').selectOption({ label: '📱 Eletrônicos' })
  await form.getByLabel('Forma de pagamento').selectOption('credit_card')
  await form.getByLabel('Cartão').selectOption({ label: cardName })
  await form.getByLabel('Parcelas').fill('3')
  await expect(form.getByText('3× de R$ 400,00')).toBeVisible()
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Compra lançada em 3 parcelas.')).toBeVisible()
  const row = transactionRow(page, description)
  await expect(row).toContainText('1/3')
  await expect(row).toContainText('R$ 400,00')
  // A compra de hoje fica no dia "Hoje" da lista.
  await expect(
    page.getByRole('region', { name: 'Hoje' }).getByRole('listitem').filter({ hasText: description }),
  ).toHaveCount(1)

  await navigate(page, 'Cartões')
  const card = page.locator('[data-slot="card"]', { hasText: cardName })
  await expect(card).toContainText('R$ 1.200,00 de R$ 3.000,00')
  await card.getByRole('button', { name: 'Ver faturas' }).click()
  await expect(page.getByRole('dialog')).toContainText(description)
})

test('formulário vazio e valor inválido mostram mensagens claras', async ({ page }) => {
  await login(page)
  await navigate(page, 'Resumo')
  await page.getByRole('button', { name: 'Novo lançamento' }).click()
  const form = page.getByRole('dialog')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(form.getByText('Informe a descrição.')).toBeVisible()
  await expect(form.getByText('Informe o valor.')).toBeVisible()
  await expect(form.getByText('Escolha a categoria.')).toBeVisible()
  await form.getByLabel('Valor').fill('dez reais')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(form.getByText('Valor inválido. Exemplo: 1.234,56')).toBeVisible()
})

test('clique duplo em Salvar cria um lançamento só', async ({ page }) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  const form = page.getByRole('dialog')
  const description = unique('Padaria')
  await form.getByLabel('Descrição').fill(description)
  await form.getByLabel('Valor').fill('12,50')
  await form.getByLabel('Categoria').selectOption({ label: '🍽️ Comida fora' })
  await form.getByRole('button', { name: 'Salvar' }).dblclick()
  await expect(page.getByText('Lançamento salvo.')).toBeVisible()
  await expect(transactionRow(page, description)).toHaveCount(1)
})

test('fixa aparece prevista no painel e é confirmada uma única vez', async ({ page }) => {
  await login(page)
  await navigate(page, 'Fixas')
  await page.getByRole('button', { name: 'Nova fixa' }).first().click()
  const form = page.getByRole('dialog')
  const description = unique('Internet')
  await form.getByLabel('Descrição').fill(description)
  await form.getByLabel('Valor').fill('99,90')
  // Dia 31 (o último do mês): a fixa nunca está vencida, então confirma direto, sem perguntar o dia.
  await form.getByLabel('Dia do mês').fill('31')
  await form.getByLabel('Categoria').selectOption({ label: '🏠 Moradia' })
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Fixa criada.')).toBeVisible()

  // No mês atual, a fixa que ainda vai vencer se confirma pelo dia dela no calendário do Resumo.
  await navigate(page, 'Resumo')
  await page
    .getByRole('grid', { name: /^Dias de / })
    .getByRole('button')
    .last()
    .click()
  const panel = page.getByRole('region', { name: /, \d{1,2} de \p{L}+$/u })
  const confirmRequests: string[] = []
  page.on('request', (request) => request.url().includes('/confirm') && confirmRequests.push(request.url()))
  const confirm = panel.getByRole('button', { name: `Confirmar ${description}` })
  await confirm.dblclick()
  await expect(page.getByText(`“${description}” confirmada.`)).toBeVisible()
  await expect(page.getByRole('button', { name: `Confirmar ${description}` })).toHaveCount(0)
  await expect(page.getByText(/conflita|já foi confirmada/)).toHaveCount(0)
  expect(confirmRequests).toHaveLength(1)
  await navigate(page, 'Lançamentos')
  await expect(transactionRow(page, description)).toHaveCount(1)
})

test('voltar no navegador mantém o mês escolhido', async ({ page }) => {
  await login(page)
  await navigate(page, 'Resumo')
  const previous = monthParam(-1)
  await page.getByRole('button', { name: 'Mês anterior' }).click()
  await expect(page).toHaveURL(new RegExp(`\\?mes=${previous}`))
  await navigate(page, 'Lançamentos')
  await expect(page).toHaveURL(new RegExp(`/lancamentos\\?mes=${previous}`))
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/financas\\?mes=${previous}`))
  await expect(page.getByRole('heading', { name: 'Resumo' })).toBeVisible()
})

test('sessão expirada leva ao login com aviso', async ({ page, context }) => {
  await login(page)
  await navigate(page, 'Resumo')
  // O Resumo ainda busca alertas, tetos e previsão depois do título aparecer; sem esperar, uma dessas respostas
  // pode chegar já sem sessão e levar ao login antes do clique abaixo.
  await page.waitForLoadState('networkidle')
  await context.clearCookies()
  // Precisa de uma requisição nova: dados já carregados continuam em cache por alguns segundos.
  await page.getByRole('button', { name: 'Mês anterior' }).click()
  await expect(page.getByRole('alert')).toContainText('Sua sessão expirou')
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
})

test('categoria em uso não é excluída e o motivo aparece', async ({ page }) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  await createTransaction(page, unique('Feira'), '30,00', '🛒 Mercado')
  await navigate(page, 'Categorias')
  await page.getByRole('button', { name: 'Excluir Mercado' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click()
  await expect(page.getByText(/Arquive-a para escondê-la/)).toBeVisible()
})

test('divisão do orçamento só salva quando soma 100%', async ({ page }) => {
  await login(page)
  await navigate(page, 'Configurações')
  // Preenche os três campos: o teste não pode depender da divisão que já estava salva.
  await page.getByLabel('Necessidades (%)').fill('60')
  await page.getByLabel('Desejos (%)').fill('30')
  await page.getByLabel('Poupança (%)').fill('20')
  await expect(page.getByText('Passou 10%')).toBeVisible()
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Os percentuais precisam somar 100%.')).toBeVisible()
  await page.getByLabel('Desejos (%)').fill('20')
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Divisão do orçamento salva.')).toBeVisible()
})

test('editar um lançamento atualiza a lista', async ({ page }) => {
  await login(page)
  await navigate(page, 'Lançamentos')
  const description = unique('Uber')
  await createTransaction(page, description, '25,00', '🚗 Transporte')
  await page.getByRole('button', { name: `Editar ${description}` }).click()
  const form = page.getByRole('dialog')
  await expect(form.getByLabel('Valor')).toHaveValue('25,00')
  await form.getByLabel('Valor').fill('31,90')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Lançamento atualizado.')).toBeVisible()
  await expect(transactionRow(page, description)).toContainText('R$ 31,90')
})

test('excluir todas as parcelas de uma compra pela tela', async ({ page }) => {
  await login(page)
  await navigate(page, 'Cartões')
  const cardName = unique('Cartão')
  await page.getByRole('button', { name: 'Novo cartão' }).first().click()
  const cardForm = page.getByRole('dialog')
  await cardForm.getByLabel('Nome do cartão').fill(cardName)
  await cardForm.getByLabel('Limite').fill('1.000')
  await cardForm.getByLabel('Dia do fechamento').fill('5')
  await cardForm.getByLabel('Dia do vencimento').fill('12')
  await cardForm.getByRole('button', { name: 'Salvar' }).click()
  await navigate(page, 'Lançamentos')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  const form = page.getByRole('dialog')
  const description = unique('Tênis')
  await form.getByLabel('Descrição').fill(description)
  await form.getByLabel('Valor').fill('300,00')
  await form.getByLabel('Categoria').selectOption({ label: '👚 Roupas' })
  await form.getByLabel('Forma de pagamento').selectOption('credit_card')
  await form.getByLabel('Cartão').selectOption({ label: cardName })
  await form.getByLabel('Parcelas').fill('2')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await page.getByRole('button', { name: `Excluir ${description}` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Todas as parcelas' }).click()
  await expect(page.getByText('Lançamento excluído.')).toBeVisible()
  await page.getByRole('button', { name: 'Próximo mês' }).click()
  await expect(transactionRow(page, description)).toHaveCount(0)
})

test('meta: criar, aportar e ver o progresso', async ({ page }) => {
  await login(page)
  await navigate(page, 'Metas')
  const goal = unique('Viagem')
  await page.getByRole('button', { name: 'Nova meta' }).first().click()
  const goalForm = page.getByRole('dialog')
  await goalForm.getByLabel('Nome da meta').fill(goal)
  await goalForm.getByLabel('Valor a juntar').fill('2.000,00')
  await goalForm.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Meta criada.')).toBeVisible()
  await navigate(page, 'Lançamentos')
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Descrição').fill('Aporte')
  await form.getByLabel('Valor').fill('500,00')
  await form.getByLabel('Categoria').selectOption({ label: '📈 Investimentos' })
  await form.getByLabel('Meta').selectOption({ label: `🎯 ${goal}` })
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Lançamento salvo.')).toBeVisible()
  await navigate(page, 'Metas')
  const card = page.locator('[data-slot="card"]', { hasText: goal })
  await expect(card).toContainText('R$ 500,00 de R$ 2.000,00')
  await expect(card).toContainText('Faltam R$ 1.500,00')
})

test('sair volta para a tela de login na hora, e recarregar não reabre o app', async ({ page }) => {
  await login(page)
  await logout(page)
  await expect(page.getByLabel('Usuário')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Usuário')).toBeVisible()
})
