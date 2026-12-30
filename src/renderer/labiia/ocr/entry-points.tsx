/**
 * Where "Recognize text…" is offered: the document's menu, the bar above a
 * PDF or a picture, and a discreet notice in the list beside a PDF with next
 * to no text. And the window itself, mounted once.
 */
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { DocumentToolbarPortal, toolbarButtonStyle } from '../../components/DocumentViewer/DocumentToolbar'
import { Icon, faExclamationTriangle } from '../../components/Icon'
import type { TextSource } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { isOpenProjectPath, useProjectStore } from '../../stores/project-store'
import { OcrDialog } from './OcrDialog'
import { OcrExtraDialog } from './OcrExtraDialog'
import { pdfLooksPoor } from './quality'
import { canRecognize, closeOcr, openOcr, useOcr, useOcrExtra } from './store'

export function OcrBadge({ source }: { source: TextSource }) {
  const { t } = useTranslation()
  const content = useDocumentStore((s) => (source.sourceType === 'pdf' ? s.sourceContents[source.guid] : undefined))
  if (source.sourceType !== 'pdf' || !pdfLooksPoor(source.formatData, content)) return null
  return (
    <span
      role="button"
      tabIndex={-1}
      className="ocr-badge"
      title={t('labiia.ocr.poorText')}
      aria-label={t('labiia.ocr.poorText')}
      style={{ display: 'inline-flex', flexShrink: 0, color: 'var(--text-muted)', cursor: 'pointer' }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); openOcr(source.guid) }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Icon icon={faExclamationTriangle} style={{ fontSize: 11 }} />
    </span>
  )
}

export function OcrMenuItem({ sourceGuid, onDone }: { sourceGuid: string; onDone: () => void }) {
  const { t } = useTranslation()
  const sourceType = useDocumentStore((s) => s.sources.find((x) => x.guid === sourceGuid)?.sourceType)
  if (!canRecognize(sourceType)) return null
  return (
    <div className="context-menu-item" onClick={() => { onDone(); openOcr(sourceGuid) }}>
      {t('labiia.ocr.menu')}
    </div>
  )
}

export function OcrToolbarButton({ sourceGuid }: { sourceGuid: string }) {
  const { t } = useTranslation()
  return (
    <DocumentToolbarPortal slot="end">
      <button type="button" style={toolbarButtonStyle} onClick={() => openOcr(sourceGuid)}>{t('labiia.ocr.menu')}</button>
    </DocumentToolbarPortal>
  )
}

export function OcrHost() {
  const target = useOcr((s) => s.target)
  const exists = useDocumentStore((s) => !!target && s.sources.some((x) => x.guid === target.sourceGuid))
  const created = useProjectStore((s) => s.creationDateTime)
  // Read so that opening another project closes the window.
  useProjectStore((s) => s.filePath)
  const stays = !!target && exists && target.project.created === created && isOpenProjectPath(target.project.path)
  useEffect(() => {
    if (target && !stays) closeOcr()
  }, [target, stays])
  const extra = useOcrExtra((s) => s.open)
  return (
    <>
      {target && stays && <OcrDialog key={target.sourceGuid} target={target} />}
      {extra && <OcrExtraDialog onClose={() => useOcrExtra.setState({ open: false })} />}
    </>
  )
}
