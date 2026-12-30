import { ArrowUpIcon, CheckIcon, MicIcon, SparklesIcon } from 'lucide-react'
import type { FormEvent, KeyboardEvent, Ref } from 'react'

import { Spinner } from '@/components/ui/spinner'
import { TODAY_FOCUS } from '@/features/today/focus'
import { isCoarsePointer } from '@/lib/pointer'
import { cn } from '@/lib/utils'

import { MAX_PHRASE, type QuickEntry } from './useQuickEntry'
import type { Speech } from './useSpeech'

/**
 * O contorno de foco da Hoje (o `TODAY_FOCUS`) no formulário inteiro, quando o foco está no campo: o contorno
 * colado no texto sumiria dentro da pílula.
 */
const FIELD_FOCUS =
  'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-solid has-[input:focus-visible]:outline-(--ring)'

const SHELL = {
  today: `today-chip h-12 rounded-full ${FIELD_FOCUS}`,
  // Na barra, o anel dos itens dela (o `focus-visible:ring` da Dock), em volta da pílula inteira.
  dock: 'h-11 rounded-full text-dock-foreground has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-dock-active',
}
/**
 * O exemplo na cor do texto do chip ou da barra (com menos, o Cobre claro fica abaixo de 4,5:1 sobre a capa, e o
 * contraste do texto da barra sobre ela já é conferido) e em itálico, para não parecer uma frase já escrita.
 */
const PLACEHOLDER = {
  today: 'placeholder:text-(--today-chip-foreground) placeholder:italic',
  dock: 'placeholder:text-dock-foreground placeholder:italic',
}
/**
 * Na Hoje, o círculo tem a cor do texto do chip (no Cobre claro, a cor do texto da coluna é branca como o chip) e a
 * seta (ou o microfone), a do fundo da página.
 */
const SEND = {
  today: `bg-(--today-chip-foreground) text-background ${TODAY_FOCUS}`,
  dock: 'bg-dock-pill text-dock-pill-foreground outline-none focus-visible:ring-2 focus-visible:ring-dock-active',
}

export interface QuickEntryFieldProps {
  entry: QuickEntry
  /**
   * Na Hoje, a pílula dos atalhos, com os avisos embaixo; na gaveta do celular, dentro da pílula da barra de baixo, e os
   * avisos vão para cima da barra, pelo `QuickEntryMessages`.
   */
  variant: 'today' | 'dock'
  inputRef?: Ref<HTMLInputElement>
  /** A voz do navegador. Sem ela, ou sem voz no navegador, o botão é sempre "Enviar". */
  speech?: Speech
}

/**
 * O campo de lançar com uma frase: o Enter ou a seta mandam ler, e o "Entendi assim" mostra o que deu. Com voz no
 * navegador e o campo vazio, o botão é o microfone; enquanto ouve, o ✓ fecha a frase.
 */
export function QuickEntryField({ entry, variant, inputRef, speech }: QuickEntryFieldProps) {
  const reading = entry.status === 'reading'
  const voice = speech?.supported ? speech : null
  const listening = voice?.listening === true
  // Com o erro ou a dica da voz na tela, o microfone aparece mesmo com uma frase guardada (8.5: "a barra mostra o
  // microfone com 'Toque no microfone para falar'"); escrever tira os dois, e o botão volta a ser "Enviar".
  const talk = voice !== null && (listening || !entry.text.trim() || Boolean(voice.error || voice.hint))

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Na tela de toque, o teclado fecha ao enviar: aberto, ele esconderia o "Entendi assim" (spec 4).
    const focused = document.activeElement
    if (isCoarsePointer() && focused instanceof HTMLElement && event.currentTarget.contains(focused)) focused.blur()
    voice?.clearMessages()
    entry.submit()
  }

  /**
   * Na Hoje, o Esc no campo fecha o card, como o X (8.3), menos enquanto ele grava. Na gaveta, o Esc é dela, e ela
   * fecha o card primeiro.
   */
  function dismissOnEscape(event: KeyboardEvent<HTMLFormElement>) {
    if (variant !== 'today' || event.key !== 'Escape' || event.defaultPrevented || !entry.reading) return
    event.preventDefault()
    if (!entry.saving) entry.dismiss()
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <form
        noValidate
        onSubmit={send}
        onKeyDown={dismissOnEscape}
        data-quick-entry={variant === 'today' ? '' : undefined}
        className={cn('flex min-w-0 items-center gap-2 pr-0.5 pl-4', SHELL[variant])}
      >
        <SparklesIcon aria-hidden className="size-4 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          aria-label="Lançar com uma frase"
          placeholder={listening ? '' : 'Ex.: gastei 32 no almoço'}
          autoComplete="off"
          enterKeyHint="send"
          maxLength={MAX_PHRASE}
          readOnly={listening}
          value={listening ? voice.partial : entry.text}
          onChange={(event) => {
            entry.setText(event.target.value)
            voice?.clearMessages()
          }}
          className={cn('h-full min-w-0 flex-1 bg-transparent text-base outline-none', PLACEHOLDER[variant])}
        />
        {listening && (
          <span aria-hidden className="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
            <span className="size-2 rounded-full bg-current motion-safe:animate-pulse" />
            ouvindo
          </span>
        )}
        {talk ? (
          <button
            type="button"
            aria-label="Falar"
            aria-pressed={listening}
            onClick={() => (listening ? voice.stop() : voice.start())}
            className={cn(
              'inline-flex size-11 shrink-0 items-center justify-center rounded-full motion-press',
              SEND[variant],
            )}
          >
            {listening ? <CheckIcon aria-hidden className="size-5" /> : <MicIcon aria-hidden className="size-5" />}
          </button>
        ) : (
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
        )}
        {/* Sempre presente, para o leitor de tela anunciar quando a escuta começa. */}
        {voice && (
          <span role="status" className="sr-only">
            {listening ? 'ouvindo' : ''}
          </span>
        )}
      </form>
      {variant === 'today' && <QuickEntryMessages entry={entry} speech={speech} />}
    </div>
  )
}

/**
 * O que o campo tem a dizer: o erro da voz, a dica do microfone e a leitura que falhou, com o "Tentar de novo". Sem
 * nada a dizer, não põe nada na tela, nem a caixa do `className`.
 */
export function QuickEntryMessages({
  entry,
  speech,
  className,
}: {
  entry: QuickEntry
  speech?: Speech
  className?: string
}) {
  const voice = speech?.supported ? speech : null
  const failed = entry.status === 'failed'
  if (!voice?.error && !voice?.hint && !failed) return null
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {voice?.error && (
        <p role="alert" className="text-sm">
          {voice.error}
        </p>
      )}
      {/* Num alerta, como o erro: um aviso que nasce com o texto nem sempre é lido (8.8). */}
      {voice?.hint && (
        <p role="alert" className="text-sm">
          {voice.hint}
        </p>
      )}
      {failed && (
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
