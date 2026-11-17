import { useMemo } from 'react'

import { useAlerts, useNotices } from '@/lib/queries'
import type { LimitAlert, Notice } from '@/lib/types'

import { alertMessage } from './limit-labels'
import { HIGHLIGHTED_KINDS, noticeMessage } from './notice-labels'

export type BellItem =
  | { type: 'alert'; key: string; createdAt: string; unread: boolean; alert: LimitAlert }
  | { type: 'notice'; key: string; createdAt: string; unread: boolean; notice: Notice }

export function bellMessage(item: BellItem): string {
  return item.type === 'alert' ? alertMessage(item.alert) : noticeMessage(item.notice)
}

function highlighted(item: BellItem): boolean {
  if (!item.unread) return false
  return item.type === 'alert' || HIGHLIGHTED_KINDS.includes(item.notice.kind)
}

/**
 * Alertas de teto e avisos numa lista só, do mais novo. `ready` diz que as duas listas já chegaram (ou falharam: uma
 * lista que falha conta como vazia, para o sino não sumir por causa da outra).
 */
export function useBellItems() {
  const alerts = useAlerts()
  const notices = useNotices()
  const ready = !alerts.isPending && !notices.isPending
  return useMemo(() => {
    const items: BellItem[] = [
      ...(alerts.data?.items ?? []).map((alert): BellItem => ({
        type: 'alert',
        key: `alert-${alert.id}`,
        createdAt: alert.created_at,
        unread: alert.read_at === null,
        alert,
      })),
      ...(notices.data?.items ?? []).map((notice): BellItem => ({
        type: 'notice',
        key: `notice-${notice.id}`,
        createdAt: notice.created_at,
        unread: notice.read_at === null && notice.closed_at === null,
        notice,
      })),
    ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    return {
      items,
      unread: (alerts.data?.unread ?? 0) + (notices.data?.unread ?? 0),
      highlighted: items.filter(highlighted),
      hasUnreadAlerts: (alerts.data?.unread ?? 0) > 0,
      hasUnreadNotices: (notices.data?.unread ?? 0) > 0,
      ready,
    }
  }, [alerts.data, notices.data, ready])
}
