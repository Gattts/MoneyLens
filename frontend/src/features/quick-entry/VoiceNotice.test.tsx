import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { speechState } from '@/test/fake-speech'

import { VOICE_NOTICE_TEXT } from './speech'
import { VoiceNotice } from './VoiceNotice'

describe('VoiceNotice', () => {
  it('o aviso "Antes de falar" diz quem transforma a voz em texto', () => {
    render(<VoiceNotice speech={speechState({ noticeOpen: true })} />)
    expect(screen.getByRole('dialog', { name: 'Antes de falar' })).toHaveAccessibleDescription(VOICE_NOTICE_TEXT)
  })

  it('"Continuar" aceita o aviso', async () => {
    const speech = speechState({ noticeOpen: true })
    render(<VoiceNotice speech={speech} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Continuar' }))
    expect(speech.acceptNotice).toHaveBeenCalledTimes(1)
    expect(speech.dismissNotice).not.toHaveBeenCalled()
  })

  it('"Agora não" e o Esc fecham sem aceitar', async () => {
    const user = userEvent.setup()
    const speech = speechState({ noticeOpen: true })
    render(<VoiceNotice speech={speech} />)
    await user.click(screen.getByRole('button', { name: 'Agora não' }))
    expect(speech.dismissNotice).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}')
    expect(speech.dismissNotice).toHaveBeenCalledTimes(2)
    expect(speech.acceptNotice).not.toHaveBeenCalled()
  })

  it('fechado ou sem voz no navegador, não aparece', () => {
    const { rerender } = render(<VoiceNotice speech={speechState()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(<VoiceNotice speech={speechState({ supported: false, noticeOpen: true })} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
