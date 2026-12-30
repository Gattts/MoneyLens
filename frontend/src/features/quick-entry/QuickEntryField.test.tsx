import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { installFakeSpeech, speechState } from '@/test/fake-speech'

import { QuickEntryField, QuickEntryMessages } from './QuickEntryField'
import { rememberNotice } from './speech'
import { type QuickEntry, useQuickEntry } from './useQuickEntry'
import { useSpeech } from './useSpeech'

vi.mock('@/lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api')>()
  return { ...original, api: { ...original.api, transactions: { ...original.api.transactions, parse: vi.fn() } } }
})

function entryOf(changes: Partial<QuickEntry> = {}): QuickEntry {
  return {
    text: '',
    setText: vi.fn(),
    status: 'idle',
    reading: null,
    readingId: 0,
    hint: false,
    saving: false,
    setSaving: vi.fn(),
    saved: vi.fn(),
    submit: vi.fn(),
    retry: vi.fn(),
    dismiss: vi.fn(),
    clear: vi.fn(),
    ...changes,
  }
}

const field = () => screen.getByRole('textbox', { name: 'Lançar com uma frase' })
const send = () => screen.getByRole('button', { name: 'Enviar' })
const talk = () => screen.getByRole('button', { name: 'Falar' })

describe('QuickEntryField', () => {
  it('o campo tem o nome, o exemplo, a tecla de enviar e o limite de 200 letras', () => {
    const ref = createRef<HTMLInputElement>()
    render(<QuickEntryField entry={entryOf()} variant="today" inputRef={ref} />)
    expect(field()).toHaveAttribute('placeholder', 'Ex.: gastei 32 no almoço')
    expect(field()).toHaveAttribute('enterkeyhint', 'send')
    expect(field()).toHaveAttribute('maxlength', '200')
    expect(field()).toHaveAttribute('autocomplete', 'off')
    expect(ref.current).toBe(field())
  })

  it('na Hoje, o formulário leva a marca e a cor dos atalhos', () => {
    render(<QuickEntryField entry={entryOf()} variant="today" />)
    const form = field().closest('form')
    expect(form).toHaveAttribute('data-quick-entry')
    expect(form).toHaveClass('today-chip')
  })

  it('digitar passa o texto adiante, e o Enter manda a frase do campo', async () => {
    const user = userEvent.setup()
    const entry = entryOf({ text: 'almoço 3' })
    render(<QuickEntryField entry={entry} variant="today" />)
    await user.type(field(), '2')
    expect(entry.setText).toHaveBeenCalledWith('almoço 32')
    await user.keyboard('{Enter}')
    expect(entry.submit).toHaveBeenCalledTimes(1)
    expect(entry.submit).toHaveBeenCalledWith()
  })

  it('"Enviar" fica desligado com o campo vazio ou só com espaços', async () => {
    const entry = entryOf({ text: '   ' })
    const { rerender } = render(<QuickEntryField entry={entryOf()} variant="today" />)
    expect(send()).toBeDisabled()
    rerender(<QuickEntryField entry={entry} variant="today" />)
    expect(send()).toBeDisabled()
    await userEvent.setup().type(field(), '{Enter}')
    expect(entry.submit).not.toHaveBeenCalled()
    rerender(<QuickEntryField entry={entryOf({ text: 'almoço 32' })} variant="today" />)
    expect(send()).toBeEnabled()
  })

  it('enquanto lê, "Enviar" fica ocupado', () => {
    const { rerender } = render(<QuickEntryField entry={entryOf({ text: 'almoço 32' })} variant="today" />)
    expect(send()).not.toHaveAttribute('aria-busy')
    rerender(<QuickEntryField entry={entryOf({ text: 'almoço 32', status: 'reading' })} variant="today" />)
    expect(send()).toHaveAttribute('aria-busy', 'true')
  })

  it('na falha, o aviso e o "Tentar de novo"', async () => {
    const entry = entryOf({ text: 'almoço 32', status: 'failed' })
    render(<QuickEntryField entry={entry} variant="today" />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Não consegui ler a frase agora.')
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Tentar de novo' }))
    expect(entry.retry).toHaveBeenCalledTimes(1)
  })

  it('sem card aberto, o Esc no campo não fecha nada', async () => {
    const user = userEvent.setup()
    const entry = entryOf({ text: 'almoço 32' })
    render(<QuickEntryField entry={entry} variant="today" />)
    await user.click(field())
    await user.keyboard('{Escape}')
    expect(entry.dismiss).not.toHaveBeenCalled()
  })
})

/** Uma tela de toque: só a pergunta do ponteiro muda. */
function touchScreen() {
  const real = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) =>
    query === '(pointer: coarse)' ? ({ ...real(query), matches: true } as MediaQueryList) : real(query),
  )
}

describe('QuickEntryField ao enviar', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each(['today', 'dock'] as const)(
    'em tela de toque, enviar tira o foco do campo, e o teclado fecha (%s)',
    async (variant) => {
      touchScreen()
      const user = userEvent.setup()
      const entry = entryOf({ text: 'almoço 32' })
      render(<QuickEntryField entry={entry} variant={variant} />)
      await user.click(field())
      await user.keyboard('{Enter}')
      expect(entry.submit).toHaveBeenCalledTimes(1)
      expect(field()).not.toHaveFocus()
    },
  )

  it('no computador, o foco continua no campo depois do Enter', async () => {
    const user = userEvent.setup()
    render(<QuickEntryField entry={entryOf({ text: 'almoço 32' })} variant="today" />)
    await user.click(field())
    await user.keyboard('{Enter}')
    expect(field()).toHaveFocus()
  })
})

describe('QuickEntryField com voz', () => {
  it('sem voz no navegador, não há "Falar"', () => {
    const { rerender } = render(<QuickEntryField entry={entryOf()} variant="today" />)
    expect(screen.queryByRole('button', { name: 'Falar' })).toBeNull()
    expect(send()).toBeDisabled()
    rerender(<QuickEntryField entry={entryOf()} variant="today" speech={speechState({ supported: false })} />)
    expect(screen.queryByRole('button', { name: 'Falar' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(send()).toBeDisabled()
  })

  it('com o campo vazio, o microfone "Falar" começa a ouvir', async () => {
    const speech = speechState()
    render(<QuickEntryField entry={entryOf()} variant="today" speech={speech} />)
    expect(talk()).toHaveAttribute('aria-pressed', 'false')
    expect(talk().querySelector('.lucide-mic')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    await userEvent.setup().click(talk())
    expect(speech.start).toHaveBeenCalledTimes(1)
    expect(speech.start).toHaveBeenCalledWith()
  })

  it('ouvindo: o ✓, o "ouvindo" e a frase parcial no campo, só para ler', async () => {
    const speech = speechState({ listening: true, partial: 'gastei 32 no' })
    render(<QuickEntryField entry={entryOf()} variant="today" speech={speech} />)
    expect(talk()).toHaveAttribute('aria-pressed', 'true')
    expect(talk().querySelector('.lucide-check')).not.toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('ouvindo')
    expect(field()).toHaveValue('gastei 32 no')
    expect(field()).toHaveAttribute('readonly')
    expect(field()).toHaveAttribute('placeholder', '')
    await userEvent.setup().click(talk())
    expect(speech.stop).toHaveBeenCalledTimes(1)
    expect(speech.start).not.toHaveBeenCalled()
  })

  it('o erro da voz e a dica do microfone, cada um num alerta: o leitor de tela anuncia os dois', () => {
    const { rerender } = render(
      <QuickEntryField
        entry={entryOf()}
        variant="today"
        speech={speechState({ error: 'Não ouvi nada. Tente de novo.' })}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Não ouvi nada. Tente de novo.')
    rerender(
      <QuickEntryField
        entry={entryOf()}
        variant="today"
        speech={speechState({ hint: 'Toque no microfone para falar' })}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Toque no microfone para falar')
  })

  it('com o erro da voz e uma frase no campo, o botão é Falar; escrever tira o erro, e o botão volta a ser Enviar', async () => {
    const entry = entryOf({ text: 'uber 18' })
    const speech = speechState({ error: 'Não ouvi nada. Tente de novo.' })
    const { rerender } = render(<QuickEntryField entry={entry} variant="today" speech={speech} />)
    expect(talk()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull()
    await userEvent.setup().type(field(), 'x')
    expect(entry.setText).toHaveBeenCalledWith('uber 18x')
    expect(speech.clearMessages).toHaveBeenCalled()
    rerender(<QuickEntryField entry={entry} variant="today" speech={speechState()} />)
    expect(send()).toBeEnabled()
  })

  it('com a dica do microfone e uma frase no campo, o botão também é Falar', () => {
    render(
      <QuickEntryField
        entry={entryOf({ text: 'uber 18' })}
        variant="today"
        speech={speechState({ hint: 'Toque no microfone para falar' })}
      />,
    )
    expect(talk()).toBeInTheDocument()
  })

  it('mandar a frase pelo Enter, com o erro da voz na tela, tira o erro e a dica', async () => {
    const entry = entryOf({ text: 'uber 18' })
    const speech = speechState({ error: 'Não ouvi nada. Tente de novo.' })
    render(<QuickEntryField entry={entry} variant="today" speech={speech} />)
    await userEvent.setup().type(field(), '{Enter}')
    expect(entry.submit).toHaveBeenCalledTimes(1)
    expect(speech.clearMessages).toHaveBeenCalled()
  })

  it('com texto escrito, volta a ser "Enviar"', () => {
    render(<QuickEntryField entry={entryOf({ text: 'almoço 32' })} variant="today" speech={speechState()} />)
    expect(screen.queryByRole('button', { name: 'Falar' })).toBeNull()
    expect(send()).toBeEnabled()
  })
})

function Talking() {
  const entry = useQuickEntry('ana')
  const speech = useSpeech((text) => entry.submit(text), 'ana')
  return <QuickEntryField entry={entry} variant="today" speech={speech} />
}

describe('a voz até a leitura', () => {
  const Fake = installFakeSpeech()
  beforeEach(() => {
    rememberNotice('ana')
    vi.mocked(api.transactions.parse).mockReset()
    vi.mocked(api.transactions.parse).mockReturnValue(new Promise(() => {}))
  })
  afterEach(() => {
    localStorage.clear()
  })

  it('uma frase final de 250 letras chega à leitura com 200', async () => {
    render(<Talking />)
    await userEvent.setup().click(talk())
    const recognition = Fake.instances.at(-1)!
    act(() => recognition.emitStart())
    act(() => recognition.emitResult('a'.repeat(250), true))
    act(() => recognition.emitEnd())
    expect(api.transactions.parse).toHaveBeenCalledTimes(1)
    expect(api.transactions.parse).toHaveBeenCalledWith({ text: 'a'.repeat(200), today: expect.any(String) })
    expect(field()).toHaveValue('a'.repeat(200))
  })
})

const NO_SOUND = 'Não ouvi nada. Tente de novo.'
const HINT = 'Toque no microfone para falar'

describe('QuickEntryField na barra de baixo', () => {
  it('os avisos não ficam dentro da barra: o campo mostra só a pílula', () => {
    render(
      <QuickEntryField
        entry={entryOf({ status: 'failed' })}
        variant="dock"
        speech={speechState({ error: NO_SOUND, hint: HINT })}
      />,
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  })

  it('o QuickEntryMessages mostra o erro da voz, a dica e a falha da leitura, com o Tentar de novo', async () => {
    const entry = entryOf({ status: 'failed' })
    render(<QuickEntryMessages entry={entry} speech={speechState({ error: NO_SOUND, hint: HINT })} />)
    const alerts = screen.getAllByRole('alert')
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      NO_SOUND,
      HINT,
      'Não consegui ler a frase agora.Tentar de novo',
    ])
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(entry.retry).toHaveBeenCalledTimes(1)
  })

  it('sem nada a dizer, o QuickEntryMessages não põe nada na tela (nem a caixa)', () => {
    const { container } = render(
      <QuickEntryMessages entry={entryOf()} speech={speechState()} className="rounded-2xl border" />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('sem voz no navegador, o erro e a dica da voz não aparecem', () => {
    const { container } = render(
      <QuickEntryMessages entry={entryOf()} speech={speechState({ supported: false, error: NO_SOUND, hint: HINT })} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('o exemplo usa a cor do texto da barra, em itálico, e o foco no campo aparece em volta da pílula', () => {
    render(<QuickEntryField entry={entryOf()} variant="dock" />)
    expect(field()).toHaveClass('placeholder:text-dock-foreground', 'placeholder:italic')
    expect(field()).not.toHaveClass('placeholder:text-dock-foreground/70')
    expect(field().closest('form')).toHaveClass('has-[input:focus-visible]:ring-2')
  })
})
