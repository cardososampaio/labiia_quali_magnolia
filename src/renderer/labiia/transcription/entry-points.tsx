/**
 * Where "Transcribe…" is offered: the AI tab, the menu of a recording and the
 * bar above it. And the window itself, mounted once.
 */
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toolbarButtonStyle } from '../../components/DocumentViewer/DocumentToolbar'
import { useDocumentStore } from '../../stores/document-store'
import { isOpenProjectPath, useProjectStore } from '../../stores/project-store'
import { closeTranscription, mediaOf, openTranscription, useTranscription } from './store'
import { TranscriptionDialog } from './TranscriptionDialog'

const useIsRecording = (sourceGuid: string): boolean =>
  useDocumentStore((s) => !!mediaOf(s.sources.find((x) => x.guid === sourceGuid)))

export function TranscriptionMenuItem({ sourceGuid, onDone }: { sourceGuid: string; onDone: () => void }) {
  const { t } = useTranslation()
  if (!useIsRecording(sourceGuid)) return null
  return (
    <div className="context-menu-item" onClick={() => { onDone(); openTranscription(sourceGuid) }}>
      {t('labiia.transcription.menu')}
    </div>
  )
}

/** For the transcript's own bar, which is already in the document's. */
export function TranscriptionToolbarButton({ sourceGuid }: { sourceGuid: string }) {
  const { t } = useTranslation()
  if (!useIsRecording(sourceGuid)) return null
  return (
    <button type="button" style={toolbarButtonStyle} title={t('labiia.transcription.ribbonHint')} onClick={() => openTranscription(sourceGuid)}>
      {t('labiia.transcription.menu')}
    </button>
  )
}

/** Beside "No transcript yet". */
export function TranscriptionInvitation({ sourceGuid }: { sourceGuid: string }) {
  const { t } = useTranslation()
  if (!useIsRecording(sourceGuid)) return null
  return (
    <div style={{ marginTop: 12 }}>
      <button type="button" className="primary" onClick={() => openTranscription(sourceGuid)}>{t('labiia.transcription.menu')}</button>
    </div>
  )
}

export function TranscriptionHost() {
  const target = useTranscription((s) => s.target)
  const exists = useDocumentStore((s) => !!target && (!target.sourceGuid || s.sources.some((x) => x.guid === target.sourceGuid)))
  const created = useProjectStore((s) => s.creationDateTime)
  // Read so that opening another project closes the window.
  useProjectStore((s) => s.filePath)
  const stays = !!target && exists && target.project.created === created && isOpenProjectPath(target.project.path)
  useEffect(() => {
    if (target && !stays) closeTranscription()
  }, [target, stays])
  return target && stays ? <TranscriptionDialog target={target} /> : null
}
