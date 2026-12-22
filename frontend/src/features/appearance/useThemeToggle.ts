import { useAppearance } from '@/lib/appearance'

import { useSaveAppearance } from './useSaveAppearance'

/** Troca entre claro e escuro a partir do que está na tela; no Automático, sai dele para o oposto do aparelho. */
export function useThemeToggle(): { dark: boolean; label: 'Usar tema claro' | 'Usar tema escuro'; toggle: () => void } {
  const { appearance, dark } = useAppearance()
  const { save } = useSaveAppearance()
  return {
    dark,
    label: dark ? 'Usar tema claro' : 'Usar tema escuro',
    toggle: () => void save({ ...appearance, theme_mode: dark ? 'claro' : 'escuro' }),
  }
}
