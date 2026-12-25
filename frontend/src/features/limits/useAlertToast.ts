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
 */
export function useAlertToast(): void {
  const { highlighted, ready } = useBellItems()
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!ready) return
    const before = seen.current
    seen.current = new Set(highlighted.map((item) => item.key))
    if (before === null) {
      if (highlighted.length === 0 || alreadyWarned()) return
      markWarned()
      toast(highlighted.length === 1 ? 'Você tem 1 aviso' : `Você tem ${highlighted.length} avisos`)
      return
    }
    const newest = highlighted.find((item) => !before.has(item.key))
    // o texto do aviso passa pelo MaskedText: com o olho fechado, o leitor de tela ouve "valor oculto"
    if (newest) toast(createElement(MaskedText, { text: bellMessage(newest) }))
  }, [highlighted, ready])
}
