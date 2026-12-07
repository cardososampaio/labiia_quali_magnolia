/**
 * Exporting from AI Results: the open file (Word, text or the original) and
 * a whole analysis (in a new folder or in a zip).
 *
 * - The backend opens the system's Save as / folder dialog and writes the
 *   file; a cancelled dialog changes nothing and says nothing.
 * - Which files may be exported is the backend's rule (`ai_export_allowed`):
 *   a file it refuses, such as the anonymisation table, gets no Export; a
 *   refusal that only comes with the export says so in place of the actions.
 * - After an export the place it went is shown; a failure shows the
 *   export's own text (access denied names the antivirus or the Mac's
 *   privacy setting and asks to save elsewhere).
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExportError, type ExportAllFormat, type ExportFormat } from '../../../labiia/ai/ai-bridge'

type Status = { kind: 'done' | 'failed'; text: string } | null

function failureText(e: unknown, fallback: string): string {
  return e instanceof ExportError ? e.message : fallback
}

function StatusLine({ status }: { status: Status }) {
  if (!status) return null
  return (
    <p className={`labiia-ai-export-status ${status.kind}`} role={status.kind === 'failed' ? 'alert' : 'status'} data-testid="ai-export-status">
      {status.text}
    </p>
  )
}

const FILE_FORMATS: { format: ExportFormat; label: string }[] = [
  { format: 'docx', label: 'labiia.ai.export.docx' },
  { format: 'txt', label: 'labiia.ai.export.txt' },
  { format: 'original', label: 'labiia.ai.export.original' }
]

/** Export of the file being shown; nothing for a file that is never exported. */
export function FileExportActions({ runId, path }: { runId: string; path: string }) {
  const { t } = useTranslation()
  const [allowed, setAllowed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const [refused, setRefused] = useState(false)

  useEffect(() => {
    let live = true
    setAllowed(false)
    setRefused(false)
    setStatus(null)
    window.api.ai
      .exportAllowed(runId, path)
      .then((ok) => live && setAllowed(ok === true))
      .catch(() => live && setAllowed(false))
    return () => {
      live = false
    }
  }, [runId, path])

  // Refused only after the click: say so in place of the actions.
  if (refused) {
    return (
      <div className="labiia-ai-export" data-testid="ai-file-export">
        <StatusLine status={{ kind: 'failed', text: t('labiia.ai.export.notExportable') }} />
      </div>
    )
  }
  if (!allowed) return null
  const save = async (format: ExportFormat) => {
    setBusy(true)
    setStatus(null)
    try {
      const dest = await window.api.ai.exportFile(runId, path, format)
      if (dest) setStatus({ kind: 'done', text: t('labiia.ai.export.savedFile', { path: dest }) })
    } catch (e) {
      if (e instanceof ExportError && e.code === 'not-exportable') setRefused(true)
      else setStatus({ kind: 'failed', text: failureText(e, t('labiia.ai.export.failed')) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="labiia-ai-export" data-testid="ai-file-export">
      <div className="labiia-ai-results-actions" role="group" aria-label={t('labiia.ai.export.export')}>
        <span className="labiia-ai-export-label">{t('labiia.ai.export.export')}</span>
        {FILE_FORMATS.map(({ format, label }) => (
          <button key={format} disabled={busy} onClick={() => void save(format)}>
            {t(label)}
          </button>
        ))}
      </div>
      <StatusLine status={status} />
    </div>
  )
}

const ALL_FORMATS: { format: ExportAllFormat; label: string }[] = [
  { format: 'folder', label: 'labiia.ai.export.toFolder' },
  { format: 'zip', label: 'labiia.ai.export.toZip' }
]

/** Export of every file of an analysis that may leave it. */
export function ExportAllActions({ runId, disabled = false }: { runId: string; disabled?: boolean }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  useEffect(() => setStatus(null), [runId])

  const save = async (format: ExportAllFormat) => {
    setBusy(true)
    setStatus(null)
    try {
      const dest = await window.api.ai.exportAll(runId, format)
      if (dest) setStatus({ kind: 'done', text: t('labiia.ai.export.savedAll', { path: dest }) })
    } catch (e) {
      setStatus({ kind: 'failed', text: failureText(e, t('labiia.ai.export.failed')) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="labiia-ai-export" data-testid="ai-export-all">
      <div className="labiia-ai-results-actions" role="group" aria-label={t('labiia.ai.export.exportAll')}>
        <span className="labiia-ai-export-label">{t('labiia.ai.export.exportAll')}</span>
        {ALL_FORMATS.map(({ format, label }) => (
          <button key={format} disabled={busy || disabled} onClick={() => void save(format)}>
            {t(label)}
          </button>
        ))}
      </div>
      <StatusLine status={status} />
    </div>
  )
}
