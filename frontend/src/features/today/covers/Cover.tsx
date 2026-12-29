import { useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { useAppearance } from '@/lib/appearance'
import type { Palette } from '@/lib/types'

import { CobreScene } from './CobreScene'
import './covers.css'
import { LenteScene } from './LenteScene'
import { PbScene } from './PbScene'
import { sceneFor } from './scenes'

function subscribeVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

const tabHidden = () => document.visibilityState === 'hidden'

function Scene({ palette, night }: { palette: Palette; night: boolean }) {
  switch (palette) {
    case 'lente':
      return <LenteScene night={night} />
    case 'pb':
      return <PbScene night={night} />
    default:
      return <CobreScene night={night} />
  }
}

/**
 * A capa da Hoje: a cena da paleta e do modo em uso, atrás da tela inteira (inclusive da barra do topo) e presa à
 * janela. Vai num portal no body, depois do fundo do app (o body::before), e por isso fica por cima dele e atrás do
 * resto. Com a aba escondida, para de animar.
 */
export function Cover() {
  const { appearance, dark } = useAppearance()
  const hidden = useSyncExternalStore(subscribeVisibility, tabHidden)
  return createPortal(
    <div
      data-cover={sceneFor(appearance.palette, dark)}
      data-paused={hidden ? '' : undefined}
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-1 overflow-hidden"
    >
      <Scene palette={appearance.palette} night={dark} />
    </div>,
    document.body,
  )
}
