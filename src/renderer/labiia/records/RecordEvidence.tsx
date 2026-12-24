/** The passages a record rests on, on its form. */
import { useTranslation } from 'react-i18next'
import { useDocumentStore } from '../../stores/document-store'
import type { PendingSelection } from '../../stores/pending-selection-store'
import { Icon, faXmark } from '../../components/Icon'
import type { EvidenceRef } from '../state/model'
import { placeOf } from './evidence'
import { goToEvidence } from './go-to-evidence'

export interface EvidenceItem {
  key: string
  sourceGuid: string
  text: string
  /** Set for a passage already on record; a selection not yet saved has none. */
  evidence?: EvidenceRef
  /** Why the text comes from the record and not from the document. */
  lost?: boolean
  area?: number
  time?: { startTime: number; endTime: number }
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export function savedEvidence(evidence: readonly EvidenceRef[]): EvidenceItem[] {
  const sources = useDocumentStore.getState().sources
  return evidence.map((e) => {
    // A passage still to be marked has no selection guid yet: its place tells it apart.
    const place = placeOf(e, sources)
    return {
      key: e.selectionGuid || JSON.stringify(e), sourceGuid: e.sourceGuid, evidence: e, text: place?.text ?? e.text ?? '',
      lost: !!place && !place.selection, area: place?.selection?.pdfRegion?.page, time: place?.selection?.timeRange
    }
  })
}

export function pendingEvidence(selection: PendingSelection): EvidenceItem {
  const at = { key: pendingKey(selection), sourceGuid: selection.sourceGuid }
  switch (selection.kind) {
    case 'text': return { ...at, text: selection.selectedText, time: selection.timeRange }
    case 'survey-cell': return { ...at, text: selection.cells.map((c) => c.selectedText).join(' … ') }
    case 'region': return { ...at, text: '', area: selection.pdfRegion.page }
    case 'time': return { ...at, text: '', time: selection }
  }
}

/** The same passage selected twice has the same key. */
export const pendingKey = (selection: PendingSelection): string => JSON.stringify(selection)

export function EvidenceList({ items, readOnly, onRemove, onGone }: {
  items: EvidenceItem[]
  readOnly: boolean
  onRemove: (item: EvidenceItem) => void
  /** The passage couldn't be opened. */
  onGone: () => void
}) {
  const { t } = useTranslation()
  const sources = useDocumentStore((s) => s.sources)
  const names = new Map(sources.map((s) => [s.guid, s.name]))
  return (
    <ul className="labiia-records-evidence">
      {items.map((item) => {
        const name = names.get(item.sourceGuid)
        const where = name ?? t('labiia.records.form.documentGone')
        return (
          <li key={item.key}>
            <div className="labiia-records-line">
              <span className="labiia-records-grow labiia-records-document" title={where}>{where}</span>
              {item.evidence && name !== undefined && (
                <button type="button" className="labiia-records-link" aria-label={t('labiia.records.form.openIn', { name: where })} onClick={() => { if (!goToEvidence(item.evidence!)) onGone() }}>
                  {t('common.open')}
                </button>
              )}
              {!readOnly && (
                <button type="button" className="secondary labiia-records-icon" aria-label={t('labiia.records.form.removeEvidence', { name: where })} title={t('labiia.records.form.removeEvidence', { name: where })} onClick={() => onRemove(item)}>
                  <Icon icon={faXmark} />
                </button>
              )}
            </div>
            {item.text && <p className="labiia-records-passage">{item.text}</p>}
            {item.area !== undefined && !item.text && <p className="labiia-records-note">{t('labiia.records.form.area', { page: item.area })}</p>}
            {item.time && <p className="labiia-records-note">{clock(item.time.startTime)} – {clock(item.time.endTime)}</p>}
            {item.lost && <p className="labiia-records-note">{t('labiia.records.form.passageLost')}</p>}
          </li>
        )
      })}
    </ul>
  )
}
