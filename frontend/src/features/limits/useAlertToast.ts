import { createElement, useEffect, useRef } from 'react'
import { toast } from 'sonner'

import { MaskedText } from '@/components/money-display'

import { bellMessage, useBellItems } from './bell-items'

const STORAGE_KEY = 'alertas-avisados'
let warnedWithoutStorage = false // quando o navegador bloqueia o sessionStorage

function alreadyWarned(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return warnedWithoutStorage
  }
}

function markWarned(): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, '1')
  } catch {
    warnedWithoutStorage = true
  }
}

/**
 * Aviso rápido do que pede atenção (alertas de teto e lembretes de hoje ou vencidos): ao entrar no app, uma vez por
 * sessão, com a contagem; e sempre que um item novo aparece durante a sessão (por exemplo, logo depois de um
 * lançamento), com o texto dele.
 *
 * Com `onToday`, a contagem de quando a sessão começa espera a primeira página fora da Hoje: lá ela falaria de outra
 * coisa que o aviso da própria Hoje e, no celular, cobriria a data e a saudação. O sino continua com o número, e o
 * aviso de um item novo aparece em qualquer página.
 *
 * Com `fromPendingNotice` (a chegada ao Resumo pelo "Ver pendências" da Hoje), a contagem conta como dada e não
 * aparece: o aviso da Hoje já falou do que há para resolver, e ela cobriria a 1ª pendência, a fatura vencida. A chegada
 * fica guardada, mesmo que o sino fique pronto depois de as Pendências tirarem o #; e só vale vinda da Hoje: um
 * #pendencias aberto de fora (um link, um favorito) não cala a contagem.
 */
export function useAlertToast(onToday = false, fromPendingNotice = false): void {
  const { highlighted, ready } = useBellItems()
  const seen = useRef<Set<string> | null>(null)
  const countPending = useRef(false)
  const wasOnToday = useRef(false)
  const arrivedFromNotice = useRef(false)
  useEffect(() => {
    if (fromPendingNotice && wasOnToday.current) arrivedFromNotice.current = true
    wasOnToday.current = onToday
    if (!ready) return
    const before = seen.current
    seen.current = new Set(highlighted.map((item) => item.key))
    if (before === null) {
      countPending.current = highlighted.length > 0 && !alreadyWarned()
    } else {
      const newest = highlighted.find((item) => !before.has(item.key))
      // o texto do aviso passa pelo MaskedText: com o olho fechado, o leitor de tela ouve "valor oculto"
      if (newest) toast(createElement(MaskedText, { text: bellMessage(newest) }))
    }
    // Sem nada destacado, a contagem guardada não vale mais: um item novo depois só mostra o texto dele.
    if (highlighted.length === 0) countPending.current = false
    if (!countPending.current || onToday) return
    countPending.current = false
    markWarned()
    if (arrivedFromNotice.current) return
    toast(highlighted.length === 1 ? 'Você tem 1 aviso' : `Você tem ${highlighted.length} avisos`)
  }, [highlighted, ready, onToday, fromPendingNotice])
}
