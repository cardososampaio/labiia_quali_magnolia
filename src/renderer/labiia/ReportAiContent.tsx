/**
 * The way to tell labiia_quali's developer about inappropriate content
 * written by an AI, beside everything an AI writes in the program. The
 * Microsoft Store asks for it (policy 11.16). It opens a public page, so it
 * says so, and nothing of the project goes along.
 */
import { useTranslation } from 'react-i18next'
import { AI_REPORT_URL } from './config'

export function ReportAiContent() {
  const { t } = useTranslation()
  return (
    <button type="button" className="secondary" title={t('labiia.ai.reportContentNote')} onClick={() => window.open(AI_REPORT_URL, '_blank')}>
      {t('labiia.ai.reportContent')}
    </button>
  )
}
