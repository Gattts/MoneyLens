import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { card } from './test-data'
import { NOTICES_KEY, type PendingNotice } from './today-notices'
import { TodayNotice } from './TodayNotice'

const SALARY: PendingNotice = {
  key: 'salario',
  title: 'Cadastre seu salário como fixa',
  text: 'Assim a conta vai até o dia do salário.',
  actionLabel: 'Cadastrar salário',
  action: { kind: 'link', to: '/fixas' },
}
const stale = (asOf: string, title: string): PendingNotice => ({
  key: `saldo:${asOf}`,
  title,
  text: 'Atualize para a conta ficar certa.',
  actionLabel: 'Atualizar saldo',
  action: { kind: 'balance' },
})
const STALE = stale('2026-11-20', 'Seu saldo é de 20/11')
const HIDE = 'Esconder aviso até amanhã'
const pending = (count: number): PendingNotice => ({
  key: `pendencias:${count}`,
  title: `Você tem ${count} pendências`,
  text: 'Confirme as fixas e marque as faturas pagas em Finanças.',
  actionLabel: 'Ver pendências',
  action: { kind: 'link', to: '/financas#pendencias' },
})

function show(notices: PendingNotice[], today = '2026-11-30') {
  const onAction = vi.fn()
  const afterLast = createRef<HTMLButtonElement>()
  const view = (list: PendingNotice[], day: string) => (
    <MemoryRouter>
      <TodayNotice notices={list} username="ana" today={day} onAction={onAction} afterLast={afterLast} />
      <button ref={afterLast}>Novo lançamento</button>
    </MemoryRouter>
  )
  const result = render(view(notices, today))
  return { onAction, rerender: (list: PendingNotice[], day: string) => result.rerender(view(list, day)) }
}

const notice = () => screen.queryByRole('region', { name: 'Aviso' })

describe('TodayNotice', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('mostra um aviso por vez: o primeiro da lista', () => {
    show([STALE, SALARY])
    expect(notice()).toHaveTextContent('Seu saldo é de 20/11')
    expect(notice()).toHaveTextContent('Atualize para a conta ficar certa.')
    expect(screen.queryByText('Cadastre seu salário como fixa')).toBeNull()
  })

  it('o X esconde o aviso, guarda no navegador e o próximo aparece', async () => {
    show([STALE, SALARY])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    expect(screen.queryByText('Seu saldo é de 20/11')).toBeNull()
    expect(notice()).toHaveTextContent('Cadastre seu salário como fixa')
    expect(JSON.parse(localStorage.getItem(NOTICES_KEY)!)).toEqual({
      ana: { day: '2026-11-30', keys: ['saldo:2026-11-20'] },
    })
  })

  it('no dia seguinte, o aviso escondido volta', async () => {
    const { rerender } = show([STALE, SALARY])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    rerender([STALE, SALARY], '2026-12-01')
    expect(notice()).toHaveTextContent('Seu saldo é de 20/11')
  })

  it('uma pendência nova aparece mesmo depois de o X esconder a anterior', async () => {
    const { rerender } = show([STALE, SALARY])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    rerender([stale('2026-11-25', 'Seu saldo é de 25/11'), SALARY], '2026-11-30')
    expect(notice()).toHaveTextContent('Seu saldo é de 25/11')
  })

  it('com o localStorage quebrado, o X ainda esconde o aviso na tela aberta', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('cheio')
    })
    show([STALE, SALARY])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    expect(notice()).toHaveTextContent('Cadastre seu salário como fixa')
  })

  it.each([
    ['guardado no navegador', () => {}],
    [
      'só na tela aberta, com o localStorage quebrado',
      () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw new Error('bloqueado')
        })
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new Error('cheio')
        })
      },
    ],
  ])('esconder 6 pendências, depois 5, e voltar a 6: o aviso aparece de novo (%s)', async (_, setup) => {
    setup()
    const { rerender } = show([pending(6)])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    rerender([pending(5)], '2026-11-30')
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    expect(notice()).toBeNull()
    rerender([pending(6)], '2026-11-30')
    expect(notice()).toHaveTextContent('Você tem 6 pendências')
  })

  it('no navegador, fica guardado um "N pendências" só: o último escondido', async () => {
    const { rerender } = show([pending(6), SALARY])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    rerender([pending(5)], '2026-11-30')
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    expect(JSON.parse(localStorage.getItem(NOTICES_KEY)!)).toEqual({
      ana: { day: '2026-11-30', keys: ['salario', 'pendencias:5'] },
    })
  })

  it('depois do X, o foco vai para a seta do próximo aviso', async () => {
    show([STALE, SALARY])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    expect(screen.getByRole('link', { name: 'Cadastrar salário' })).toHaveFocus()
  })

  it('depois do X do último aviso, o foco vai para o afterLast', async () => {
    show([SALARY])
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    expect(notice()).toBeNull()
    expect(screen.getByRole('button', { name: 'Novo lançamento' })).toHaveFocus()
  })

  it('a seta de link leva ao endereço; as outras chamam onAction', async () => {
    const { rerender, onAction } = show([SALARY])
    expect(screen.getByRole('link', { name: 'Cadastrar salário' })).toHaveAttribute('href', '/fixas')
    const nubank = card({ name: 'Nubank', check_dates: true })
    rerender(
      [
        {
          key: 'datas:7:2026-10',
          title: 'Confira as datas da fatura do Nubank',
          text: 'Veja no app do banco quando ela fecha e vence.',
          actionLabel: 'Conferir datas',
          action: { kind: 'dates', card: nubank },
        },
      ],
      '2026-11-30',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Conferir datas' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'dates', card: nubank })
  })

  it('o X de uma conta não esconde o aviso de outra na mesma tela', async () => {
    const view = (username: string) => (
      <MemoryRouter>
        <TodayNotice
          notices={[STALE, SALARY]}
          username={username}
          today="2026-11-30"
          onAction={vi.fn()}
          afterLast={createRef()}
        />
      </MemoryRouter>
    )
    const { rerender } = render(view('ana'))
    await userEvent.click(screen.getByRole('button', { name: HIDE }))
    expect(notice()).toHaveTextContent('Cadastre seu salário como fixa')
    rerender(view('bia'))
    expect(notice()).toHaveTextContent('Seu saldo é de 20/11')
  })

  it('sem aviso, não renderiza nada', () => {
    const { container } = render(
      <MemoryRouter>
        <TodayNotice notices={[]} username="ana" today="2026-11-30" onAction={vi.fn()} afterLast={createRef()} />
      </MemoryRouter>,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('um clique duplo no X esconde um aviso só', async () => {
    show([STALE, SALARY])
    // O user-event manda detail 2 no 2º clique, e o X é o mesmo nó nos dois avisos, como no navegador.
    await userEvent.dblClick(screen.getByRole('button', { name: HIDE }))
    expect(notice()).toHaveTextContent('Cadastre seu salário como fixa')
    expect(JSON.parse(localStorage.getItem(NOTICES_KEY)!)).toEqual({
      ana: { day: '2026-11-30', keys: ['saldo:2026-11-20'] },
    })
  })
})
