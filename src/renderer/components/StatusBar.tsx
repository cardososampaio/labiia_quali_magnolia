/**
 * Status bar along the bottom of the main window: whether the project is
 * saved, and how many sources and codes it holds. Auto-save writes edits
 * within seconds, so "Edited" turns back into "Saved" on its own. When the
 * last save left files of AI analyses out of the project file, one more item
 * says so (labiia/ai/ai-save-notice.ts), with the first names as its tooltip.
 */
import { useProjectStore } from '../stores/project-store'
import { useDocumentStore } from '../stores/document-store'
import { useCodeStore } from '../stores/code-store'
import type { Code } from '../models/types'
import { Icon, faCheck, faPen } from './Icon'
import { t } from '../i18n'
import { useAiSaveNotice } from '../labiia/ai/ai-save-notice'
import { analyticCodes } from '../labiia/system-codes' // labiia_quali

function countCodes(codes: Code[]): number {
  return codes.reduce((n, code) => n + 1 + countCodes(code.children), 0)
}

export function StatusBar(): JSX.Element {
  const isDirty = useProjectStore((s) => s.isDirty)
  const hasFile = useProjectStore((s) => !!s.filePath)
  const sources = useDocumentStore((s) => s.sources.length)
  const codes = useCodeStore((s) => countCodes(analyticCodes(s.codes)))
  const filePath = useProjectStore((s) => s.filePath)
  const notice = useAiSaveNotice()
  const aiSkipped = notice.count > 0 && !!filePath && notice.filePath === filePath ? notice.count : 0

  const saveState = !hasFile ? t('labiia.status.notSavedYet') : isDirty ? t('labiia.status.edited') : t('labiia.status.saved')

  return (
    <div className="status-bar" role="status">
      <span className={`status-bar-item status-save${isDirty || !hasFile ? ' status-save-pending' : ''}`}>
        <Icon icon={isDirty || !hasFile ? faPen : faCheck} />
        {saveState}
      </span>
      <span className="status-bar-item">
        {t('labiia.status.source', { count: sources })}
      </span>
      <span className="status-bar-item">
        {t('labiia.status.code', { count: codes })}
      </span>
      {aiSkipped > 0 && (
        <span className="status-bar-item status-ai-skipped" data-testid="ai-save-skipped" title={notice.first.join('\n')}>
          {t('labiia.ai.save.skipped', { count: aiSkipped })}
        </span>
      )}
    </div>
  )
}
