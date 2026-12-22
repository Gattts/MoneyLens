import { EyeIcon, EyeOffIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { setValuesHidden, useValuesHidden } from '@/lib/hidden-values'

/** O olho da barra do topo: o nome diz o que o clique faz (sem aria-pressed, que contradiria o nome). */
export function HideValuesButton() {
  const hidden = useValuesHidden()
  const label = hidden ? 'Mostrar valores' : 'Ocultar valores'
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={() => setValuesHidden(!hidden)}
    >
      {hidden ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
    </Button>
  )
}
