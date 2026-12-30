import { FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'

import { VOICE_NOTICE_TEXT } from './speech'
import type { Speech } from './useSpeech'

const TOUCH = 'h-auto min-h-11 px-4 md:min-h-9'

/** O aviso da primeira vez, antes de ouvir: quem transforma a voz em texto é o navegador. */
export function VoiceNotice({ speech }: { speech: Speech }) {
  if (!speech.supported) return null
  return (
    <FormDialog
      open={speech.noticeOpen}
      onOpenChange={(open) => {
        if (!open) speech.dismissNotice()
      }}
      title="Antes de falar"
      description={VOICE_NOTICE_TEXT}
    >
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className={TOUCH} onClick={speech.dismissNotice}>
          Agora não
        </Button>
        <Button type="button" className={TOUCH} onClick={speech.acceptNotice}>
          Continuar
        </Button>
      </div>
    </FormDialog>
  )
}
