import type { Palette } from '@/lib/types'

export type SceneName = 'cobre-dia' | 'cobre-noite' | 'lente-dia' | 'lente-noite' | 'pb-dia' | 'pb-noite'

export const SCENES: SceneName[] = ['cobre-dia', 'cobre-noite', 'lente-dia', 'lente-noite', 'pb-dia', 'pb-noite']

/** A capa segue a paleta e o modo em uso (o Automático também): o claro é o dia, o escuro é a noite. */
export function sceneFor(palette: Palette, dark: boolean): SceneName {
  return `${palette}-${dark ? 'noite' : 'dia'}`
}
