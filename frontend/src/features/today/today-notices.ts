import { currentMonth, formatDayMonth, formatMonthName } from '@/lib/dates'
import type { Card, Leftover } from '@/lib/types'

export type NoticeAction =
  | { kind: 'balance' }
  | { kind: 'dates'; card: Card }
  | { kind: 'link'; to: '/faturas' | '/fixas' | '/financas' | '/financas#pendencias' }

export interface PendingNotice {
  /** O que identifica a pendência: uma pendência nova ganha outra chave e aparece mesmo depois do X. */
  key: string
  title: string
  text: string
  actionLabel: string
  action: NoticeAction
}

/**
 * O texto do aviso de saldo antigo, sem a data, que já está no título. Segue o lembrete do card do Resumo
 * (`staleText`).
 */
export function staleNoticeText(leftover: Leftover): string {
  const asOf = leftover.balance?.as_of
  const last = leftover.salary?.last_date
  if (!asOf || !last) return 'Atualize para a conta ficar certa.'
  if (last <= asOf) {
    // Antigo porque o salário foi confirmado depois de o saldo ser salvo, com uma data de até o dia dele.
    return `O salário de ${formatDayMonth(last)} foi confirmado depois. Se ele entrou depois que você informou o saldo, atualize.`
  }
  return `É de antes do salário de ${formatDayMonth(last)}. Atualize para a conta ficar certa.`
}

/**
 * As pendências da Hoje, na ordem de prioridade: as fixas e faturas a resolver (que ficam nas Pendências do Resumo),
 * saldo antigo, datas da fatura para conferir (um cartão por vez, na ordem da lista), importação com itens parados e
 * salário sem fixa. Sem saldo informado não há aviso de saldo: a frase da Hoje já pede o saldo.
 */
export function pendingNotices(input: {
  leftover?: Leftover
  cards?: Card[]
  standbyCount?: number
  /** Quantas linhas as Pendências do Resumo têm. A chave muda com o número: uma pendência nova volta depois do X. */
  pendingCount?: number
  /** O dia de hoje (AAAA-MM-DD): o mês da fatura no aviso das datas leva o ano só quando é outro. */
  today?: string
}): PendingNotice[] {
  const { leftover, cards = [], standbyCount = 0, pendingCount = 0, today = currentMonth() } = input
  const notices: PendingNotice[] = []
  if (pendingCount > 0) {
    notices.push({
      key: `pendencias:${pendingCount}`,
      title: pendingCount === 1 ? 'Você tem 1 pendência' : `Você tem ${pendingCount} pendências`,
      text: 'Confirme as fixas e marque as faturas pagas em Finanças.',
      actionLabel: 'Ver pendências',
      action: { kind: 'link', to: '/financas#pendencias' },
    })
  }
  const balance = leftover?.balance
  if (leftover && balance?.stale) {
    notices.push({
      key: `saldo:${balance.as_of}`,
      title: `Seu saldo é de ${formatDayMonth(balance.as_of)}`,
      text: staleNoticeText(leftover),
      actionLabel: 'Atualizar saldo',
      action: { kind: 'balance' },
    })
  }
  for (const card of cards) {
    if (!card.check_dates || card.archived) continue
    const invoice = card.current_invoice
    notices.push({
      key: `datas:${card.id}:${invoice.month}`,
      // O mês diz qual fatura: a seta abre a aberta, e o card pode mostrar, logo abaixo, outra que vence em breve.
      title: `Confira as datas da fatura de ${formatMonthName(invoice.month, today)} do ${card.name}`,
      text: 'Veja no app do banco quando ela fecha e vence.',
      actionLabel: 'Conferir datas',
      // A janela só edita o que a fatura deixa; sem nada editável, o Resumo mostra as datas e o lembrete.
      action:
        invoice.can_edit_closing || invoice.can_edit_due ? { kind: 'dates', card } : { kind: 'link', to: '/financas' },
    })
  }
  if (standbyCount > 0) {
    notices.push({
      key: `standby:${standbyCount}`,
      title: 'Uma importação tem itens parados',
      text: 'Resolva para eles virarem lançamentos.',
      actionLabel: 'Resolver importação',
      action: { kind: 'link', to: '/faturas' },
    })
  }
  if (leftover && leftover.salary === null) {
    notices.push({
      key: 'salario',
      title: 'Cadastre seu salário como fixa',
      text: 'Assim a conta vai até o dia do salário.',
      actionLabel: 'Cadastrar salário',
      action: { kind: 'link', to: '/fixas' },
    })
  }
  return notices
}

/** No navegador: `{ [conta]: { day: 'AAAA-MM-DD', keys: [...] } }`, só com os avisos escondidos no dia. */
export const NOTICES_KEY = 'moneylens:hoje-avisos'

type Stored = Record<string, { day: string; keys: string[] }>

/** O que está guardado. Lixo, formato errado ou `localStorage` que lança valem como nada guardado. */
function readStored(): Stored {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(NOTICES_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Stored) : {}
  } catch {
    return {}
  }
}

/** Os avisos que a conta escondeu hoje. Um dia diferente de `today` vale como nada escondido. */
export function dismissedKeys(username: string, today: string): Set<string> {
  const entry = readStored()[username]
  if (!entry || entry.day !== today || !Array.isArray(entry.keys)) return new Set()
  return new Set(entry.keys.filter((key): key is string => typeof key === 'string'))
}

/**
 * Os escondidos depois de esconder `key`. O "N pendências" de outro número sai: o aviso volta quando o número muda, e
 * voltaria a não aparecer se o número repetisse um já escondido (6, depois 5, e 6 de novo).
 */
export function withDismissed(keys: Set<string>, key: string): Set<string> {
  const pending = (item: string) => item.startsWith('pendencias:')
  return new Set([...[...keys].filter((item) => !(pending(key) && pending(item))), key])
}

/** Esconde o aviso até o dia seguinte. A escrita que falha (modo privado, cota cheia) é ignorada. */
export function dismissNotice(username: string, key: string, today: string): void {
  // Guarda só o que ainda vale: as entradas de hoje, de qualquer conta. As de outros dias não escondem mais nada, e
  // sem esse filtro a chave cresceria a cada dia e a cada conta que já entrou neste navegador.
  const current = Object.fromEntries(
    Object.entries(readStored()).filter(
      ([, entry]) => entry !== null && typeof entry === 'object' && entry.day === today,
    ),
  )
  const keys = withDismissed(dismissedKeys(username, today), key)
  try {
    localStorage.setItem(NOTICES_KEY, JSON.stringify({ ...current, [username]: { day: today, keys: [...keys] } }))
  } catch {
    // Sem onde guardar: o aviso fica escondido só na tela aberta.
  }
}
