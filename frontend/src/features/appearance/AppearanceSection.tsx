import { SectionCard } from '@/components/page'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Badge } from '@/components/ui/badge'
import { useAppearance } from '@/lib/appearance'
import type { Palette, ThemeMode } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useSaveAppearance } from './useSaveAppearance'

const PALETTES: ReadonlyArray<{ value: Palette; label: string; standard?: boolean }> = [
  { value: 'cobre', label: 'Cobre e petróleo', standard: true },
  { value: 'lente', label: 'Lente' },
  { value: 'pb', label: 'Preto e branco' },
]

const MODES: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: 'claro', label: 'Claro' },
  { value: 'escuro', label: 'Escuro' },
  { value: 'auto', label: 'Automático' },
]

/**
 * Um pedaço da tela desenhado com os tokens da própria paleta (sem variantes dark: aqui dentro). Repete a fonte e
 * o fundo porque o que vem do <html> já chega calculado com a paleta da pessoa.
 */
function PaletteMiniature({ palette, dark = false }: { palette: Palette; dark?: boolean }) {
  return (
    <div
      data-palette={palette}
      className={cn(
        'relative h-20 flex-1 overflow-hidden rounded-lg border font-sans text-foreground [background:var(--app-bg)]',
        dark && 'dark',
      )}
    >
      <div className="absolute inset-x-2 top-2 flex flex-col gap-1 rounded-md border bg-card p-1.5">
        <span className="h-1.5 w-2/3 rounded-full bg-foreground/80" />
        <span className="h-1.5 w-1/3 rounded-full bg-income" />
        <span className="h-1.5 w-1/2 rounded-full bg-muted-foreground/60" />
      </div>
      <div className="absolute inset-x-3 bottom-2 flex h-4 items-center justify-center gap-1.5 rounded-full border border-dock-border bg-dock">
        <span className="size-1.5 rounded-full bg-dock-active" />
        <span className="size-1.5 rounded-full bg-dock-foreground" />
        <span className="size-2.5 rounded-full bg-brand" />
      </div>
    </div>
  )
}

export function AppearanceSection() {
  const { appearance } = useAppearance()
  const { save } = useSaveAppearance()

  return (
    <SectionCard title="Aparência" description="Cada pessoa escolhe a sua, e a escolha vale em todos os aparelhos.">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <span id="appearance-palette" className="text-sm font-medium">
            Paleta
          </span>
          <div role="radiogroup" aria-labelledby="appearance-palette" className="grid gap-3 sm:grid-cols-3">
            {PALETTES.map((option) => {
              const checked = appearance.palette === option.value
              return (
                <label
                  key={option.value}
                  className={cn(
                    'flex cursor-pointer flex-col gap-2 rounded-xl border p-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                    checked ? 'border-brand ring-1 ring-brand' : 'hover:bg-muted/60',
                  )}
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name="palette"
                    value={option.value}
                    checked={checked}
                    onChange={() => void save({ ...appearance, palette: option.value })}
                  />
                  <span className="flex gap-2" aria-hidden>
                    <PaletteMiniature palette={option.value} />
                    <PaletteMiniature palette={option.value} dark />
                  </span>
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {option.label}
                    {option.standard && <Badge variant="secondary">Padrão</Badge>}
                  </span>
                </label>
              )
            })}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium" aria-hidden>
            Modo
          </span>
          <SegmentedControl
            label="Modo"
            name="theme_mode"
            value={appearance.theme_mode}
            options={MODES}
            onChange={(theme_mode) => void save({ ...appearance, theme_mode })}
          />
          <p className="text-xs text-muted-foreground">Automático segue o claro/escuro do aparelho.</p>
        </div>
      </div>
    </SectionCard>
  )
}
