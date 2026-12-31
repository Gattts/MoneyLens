import { PencilIcon, Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'

interface RowActionsProps {
  /** Nome do item, usado no rótulo acessível ("Editar Aluguel"). */
  label: string
  onEdit: () => void
  onDelete: () => void
  /** Ações extras entre Editar e Excluir, como arquivar. */
  children?: ReactNode
  /** No celular, os botões ganham o alvo de 44 × 44 (a lista de Lançamentos por dia). */
  touch?: boolean
}

/** Botões de ação de uma linha de tabela ou de lista. */
export function RowActions({ label, onEdit, onDelete, children, touch = false }: RowActionsProps) {
  const size = touch ? 'max-md:size-11' : undefined
  return (
    <div className="flex justify-end">
      <Button variant="ghost" size="icon-sm" className={size} aria-label={`Editar ${label}`} onClick={onEdit}>
        <PencilIcon />
      </Button>
      {children}
      <Button variant="ghost" size="icon-sm" className={size} aria-label={`Excluir ${label}`} onClick={onDelete}>
        <Trash2Icon />
      </Button>
    </div>
  )
}
