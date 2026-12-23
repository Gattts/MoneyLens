import { MoonIcon, SunIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'

import { useThemeToggle } from './useThemeToggle'

export function ThemeToggle() {
  const { dark, label, toggle } = useThemeToggle()
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} onClick={toggle}>
      {/* Os dois ícones ficam no botão e cruzam girando na troca (.icon-swap, no index.css). */}
      <span className="icon-swap" aria-hidden>
        <MoonIcon data-shown={!dark} />
        <SunIcon data-shown={dark} />
      </span>
    </Button>
  )
}
