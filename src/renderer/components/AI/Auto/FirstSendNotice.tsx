/**
 * The notice that the corpus text will be sent to the chosen service,
 * shown the first time each service is used (`firstSendSeen` in the AI
 * settings remembers the services already announced).
 */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { SERVICE_NAMES, isHosted } from '../../../labiia/ai/ai-connections-store'
import type { ServiceId } from '../../../labiia/ai/types'

interface Props {
  service: ServiceId
  onContinue: () => void
  onBack: () => void
}

export function FirstSendNotice({ service, onContinue, onBack }: Props) {
  const { t } = useTranslation()
  // Focused when it opens, so Escape goes back from here.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])
  return (
    <div className="modal-overlay labiia-ai-stacked" onClick={onBack}>
      <div
        ref={box}
        className="modal labiia-ai-first-send"
        role="dialog"
        tabIndex={-1}
        aria-label={t('labiia.ai.firstSend.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // Escape goes back here only, never on to the settings screen.
          e.stopPropagation()
          if (e.key === 'Escape') onBack()
        }}
      >
        <h2>{t('labiia.ai.firstSend.title')}</h2>
        <p>
          {service === 'connected-app'
            ? t('labiia.ai.apps.firstSend')
            : isHosted(service) ? t(`labiia.ai.apps.note.${service}`) : t('labiia.ai.firstSend.text', { service: SERVICE_NAMES[service] })}
        </p>
        <p className="labiia-ai-muted">{t('labiia.ai.firstSend.detail')}</p>
        <div className="modal-actions">
          <button onClick={onBack}>{t('labiia.ai.firstSend.back')}</button>
          <button className="primary" onClick={onContinue}>{t('labiia.ai.firstSend.continue')}</button>
        </div>
      </div>
    </div>
  )
}
