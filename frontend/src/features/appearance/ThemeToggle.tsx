import { MoonIcon, SunIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'

import { useThemeToggle } from './useThemeToggle'

export function ThemeToggle() {
  const { dark, label, toggle } = useThemeToggle()
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} onClick={toggle}>
      {dark ? <SunIcon aria-hidden /> : <MoonIcon aria-hidden />}
    </Button>
  )
}
