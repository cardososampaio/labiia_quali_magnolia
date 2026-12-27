/**
 * The warning before an automatic AI analysis runs: it tends to take long
 * and to use many credits or much of the plan, so it recommends a smaller
 * model with extra high reasoning effort at least, and shows the size of
 * the run (approximate: it promises no figures).
 *
 * An analysis led by the program step by step (thematic analysis, grounded
 * theory, discourse analysis) recommends high effort instead: at extra high
 * the main analyst goes into more depth but can take several times longer, so a first
 * run at high shows the researcher the result in a reasonable time.
 *
 * A content analysis also shows its paragraphs, says how many proposals
 * there may be to review when they pass `MANY_PROPOSALS`, and declares the
 * calls beyond classification (the codebook built by the AI, the pilot and
 * the anonymisation), so no call goes unannounced.
 */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { SERVICE_NAMES, isHosted } from '../../../labiia/ai/ai-connections-store'
import type { ServiceId } from '../../../labiia/ai/types'

/** Above this many paragraphs the warning names the proposals to review. */
export const MANY_PROPOSALS = 2000

export interface RunWarningProps {
  words: number
  calls: number
  /** An analysis led by the program gives a range: `calls` is its minimum, this its
   *  maximum, with the time the range takes. */
  callsMax?: number
  minutes?: { min: number; max: number }
  service: ServiceId
  model: string
  /** Content analysis only. */
  ac?: {
    paragraphs: number
    proposals: number
    extra: { pilot: number; induction: boolean; anonymize: number }
  }
  /** Calls to find the names to anonymise, for an analysis led by the program (a
   *  content analysis gives its own in `ac.extra`). */
  anonymizeCalls?: number
  /** An analysis led by the program, which recommends high effort for a first run. */
  guided?: boolean
  /** PDFs analysed whole, as one unit each (their names). */
  wholePdfs?: string[]
  onRun: () => void
  onBack: () => void
}

export function RunWarningDialog({ words, calls, callsMax, minutes, service, model, ac, anonymizeCalls = 0, guided = false, wholePdfs = [], onRun, onBack }: RunWarningProps) {
  const anonymize = ac ? ac.extra.anonymize : anonymizeCalls
  const { t } = useTranslation()
  // Focused when it opens, so Escape goes back from here.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])
  return (
    <div className="modal-overlay labiia-ai-stacked" onClick={onBack}>
      <div
        ref={box}
        className="modal labiia-ai-run-warning"
        role="dialog"
        tabIndex={-1}
        aria-label={t('labiia.ai.runWarning.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // Escape goes back here only, never on to the settings screen.
          e.stopPropagation()
          if (e.key === 'Escape') onBack()
        }}
      >
        <h2>{t('labiia.ai.runWarning.title')}</h2>
        <p>{t('labiia.ai.runWarning.long')}</p>
        <p className="labiia-ai-warning">{t(guided ? 'labiia.ai.runWarning.recommendAtr' : 'labiia.ai.runWarning.recommend')}</p>
        {isHosted(service) && <p className="labiia-ai-warning">{t(`labiia.ai.apps.warning.${service}`)}</p>}
        <ul className="labiia-ai-estimate">
          <li>{t('labiia.ai.runWarning.service', { name: SERVICE_NAMES[service] })}</li>
          {service !== 'connected-app' && <li>{t('labiia.ai.runWarning.model', { name: model })}</li>}
          <li>{t('labiia.ai.runWarning.words', { count: words })}</li>
          {ac && <li>{t('labiia.ai.runWarning.paragraphs', { count: ac.paragraphs })}</li>}
          {callsMax !== undefined && callsMax > calls ? (
            <li>{t('labiia.ai.runWarning.callsRange', { min: calls, max: callsMax })}</li>
          ) : (
            <li>{t('labiia.ai.runWarning.calls', { count: calls })}</li>
          )}
          {minutes && <li>{t('labiia.ai.runWarning.timeRange', { min: minutes.min, max: minutes.max })}</li>}
          {ac?.extra.induction && <li>{t('labiia.ai.runWarning.extraInduce')}</li>}
          {ac && ac.extra.pilot > 0 && <li>{t('labiia.ai.runWarning.extraPilot', { count: ac.extra.pilot })}</li>}
          {anonymize > 0 && <li>{t('labiia.ai.runWarning.extraAnonymize', { count: anonymize })}</li>}
        </ul>
        {ac && ac.paragraphs > MANY_PROPOSALS && (
          <p className="labiia-ai-warning">{t('labiia.ai.runWarning.manyProposals', { count: ac.proposals })}</p>
        )}
        {wholePdfs.length > 0 && <p className="labiia-ai-note">{t('labiia.ai.spec.wholePdfs', { count: wholePdfs.length, names: wholePdfs.join(', ') })}</p>}
        <p className="labiia-ai-muted">{t('labiia.ai.runWarning.approximate')}</p>
        <div className="modal-actions">
          <button onClick={onBack}>{t('labiia.ai.runWarning.back')}</button>
          <button className="primary" onClick={onRun}>{t('labiia.ai.runWarning.run')}</button>
        </div>
      </div>
    </div>
  )
}
