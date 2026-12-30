import { ArrowUpIcon, SparklesIcon } from 'lucide-react'
import type { FormEvent, Ref } from 'react'

import { Spinner } from '@/components/ui/spinner'
import { TODAY_FOCUS } from '@/features/today/focus'
import { cn } from '@/lib/utils'

import { MAX_PHRASE, type QuickEntry } from './useQuickEntry'

/**
 * O contorno de foco da Hoje (o `TODAY_FOCUS`) no formulário inteiro, quando o foco está no campo: o contorno
 * colado no texto sumiria dentro da pílula.
 */
const FIELD_FOCUS =
  'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-solid has-[input:focus-visible]:outline-(--ring)'

const SHELL = {
  today: `today-chip h-12 rounded-full ${FIELD_FOCUS}`,
  dock: 'h-11 rounded-full text-dock-foreground',
}
/**
 * O exemplo na cor do texto do chip (com menos, o Cobre claro fica abaixo de 4,5:1 sobre a capa) e em itálico, para
 * não parecer uma frase já escrita.
 */
const PLACEHOLDER = {
  today: 'placeholder:text-(--today-chip-foreground) placeholder:italic',
  dock: 'placeholder:text-dock-foreground/70 placeholder:italic',
}
/**
 * Na Hoje, o círculo tem a cor do texto do chip (no Cobre claro, a cor do texto da coluna é branca como o chip) e a
 * seta, a do fundo da página.
 */
const SEND = {
  today: `bg-(--today-chip-foreground) text-background ${TODAY_FOCUS}`,
  dock: 'bg-dock-pill text-dock-pill-foreground outline-none focus-visible:ring-2 focus-visible:ring-dock-active',
}

export interface QuickEntryFieldProps {
  entry: QuickEntry
  /** Na Hoje, a pílula dos atalhos; na gaveta do celular, dentro da pílula da barra de baixo. */
  variant: 'today' | 'dock'
  inputRef?: Ref<HTMLInputElement>
}

/** O campo de lançar com uma frase: o Enter ou a seta mandam ler, e o "Entendi assim" mostra o que deu. */
export function QuickEntryField({ entry, variant, inputRef }: QuickEntryFieldProps) {
  const reading = entry.status === 'reading'

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    entry.submit()
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <form
        noValidate
        onSubmit={send}
        data-quick-entry={variant === 'today' ? '' : undefined}
        className={cn('flex min-w-0 items-center gap-2 pr-0.5 pl-4', SHELL[variant])}
      >
        <SparklesIcon aria-hidden className="size-4 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          aria-label="Lançar com uma frase"
          placeholder="gastei 32 no almoço"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={MAX_PHRASE}
          value={entry.text}
          onChange={(event) => entry.setText(event.target.value)}
          className={cn('h-full min-w-0 flex-1 bg-transparent text-base outline-none', PLACEHOLDER[variant])}
        />
        <button
          type="submit"
          aria-label="Enviar"
          aria-busy={reading || undefined}
          disabled={!entry.text.trim()}
          className={cn(
            'inline-flex size-11 shrink-0 items-center justify-center rounded-full motion-press disabled:opacity-50',
            SEND[variant],
          )}
        >
          {reading ? <Spinner aria-hidden className="size-5" /> : <ArrowUpIcon aria-hidden className="size-5" />}
        </button>
      </form>
      {entry.status === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-x-2 text-sm">
          <span>Não consegui ler a frase agora.</span>
          <button
            type="button"
            onClick={entry.retry}
            className={cn('min-h-11 rounded-sm font-medium underline underline-offset-4 md:min-h-9', TODAY_FOCUS)}
          >
            Tentar de novo
          </button>
        </div>
      )}
    </div>
  )
}
