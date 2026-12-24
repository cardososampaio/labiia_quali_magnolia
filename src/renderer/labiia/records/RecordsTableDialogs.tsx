/** What the table of records asks before it deletes or merges its rows. */
import { useId, useMemo, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { ExtractionRecord, FieldValue } from '../state/model'
import { useLabiiaState } from '../state/store'
import { conflictsOf, deleteRecords, mergeRecords } from './edit'
import { showValue } from './field-values'
import { lostWith } from './records-panel-model'
import type { RecordRow } from './records-table-model'

function Dialog({ title, onClose, width, children }: { title: string; onClose: () => void; width: number; children: ReactNode }) {
  const id = useId()
  const onKeyDown = (e: KeyboardEvent): void => {
    // Keys typed in a dialog never reach the windows behind it.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }
  return createPortal(
    <div className="modal-overlay" onClick={(e) => e.stopPropagation()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={onKeyDown} style={{ width, maxWidth: '92vw', maxHeight: '88vh', overflow: 'auto', fontSize: 12 }}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  )
}

export function RecordsDeleteDialog({ guids, onClose }: { guids: string[]; onClose: () => void }) {
  const { t } = useTranslation()
  const records = useLabiiaState((s) => s.data.records)
  const lost = useMemo(() => {
    const chosen = new Set(guids)
    return lostWith(records.filter((r) => chosen.has(r.guid)))
  }, [records, guids])
  return (
    <Dialog title={t('labiia.records.table.deleteTitle', { count: lost.records })} onClose={onClose} width={440}>
      <p>{t('labiia.records.table.deleteExplain', { count: lost.passages })}</p>
      <div className="modal-actions">
        <button type="button" className="secondary" autoFocus onClick={onClose}>{t('common.cancel')}</button>
        <button type="button" className="danger" onClick={() => { deleteRecords(guids); onClose() }}>{t('common.delete')}</button>
      </div>
    </Dialog>
  )
}

/** Records become one. The person says which one stays and, field by field
 *  where they disagree, what it says from then on. */
export function RecordsMergeDialog({ guids, rows, onClose }: { guids: string[]; rows: RecordRow[]; onClose: (into?: string) => void }) {
  const { t, i18n } = useTranslation()
  const chosenRows = useMemo(() => {
    const chosen = new Set(guids)
    return rows.filter((r) => chosen.has(r.key))
  }, [rows, guids])
  const type = useLabiiaState((s) => s.data.recordTypes.find((x) => x.guid === chosenRows[0]?.record.typeGuid))
  const [into, setInto] = useState(guids[0])
  const [picked, setPicked] = useState<Record<string, string>>({})
  const conflicts = useMemo(() => (type ? conflictsOf(chosenRows.map((r) => r.record), type.fields) : []), [type, chosenRows])
  if (!type || chosenRows.length < 2) return null

  const kept: ExtractionRecord = (chosenRows.find((r) => r.key === into) ?? chosenRows[0]).record
  // Until another is picked, each field keeps what the record that stays says.
  const valueFor = (fieldGuid: string, values: FieldValue[]): FieldValue => {
    const key = picked[fieldGuid] ?? JSON.stringify(kept.values[fieldGuid])
    return values.find((v) => JSON.stringify(v) === key) ?? values[0]
  }

  const merge = (): void => {
    const chosen = Object.fromEntries(conflicts.map((c) => [c.field.guid, valueFor(c.field.guid, c.values)]))
    if (mergeRecords(guids, kept.guid, chosen)) onClose(kept.guid)
    else onClose()
  }

  return (
    <Dialog title={t('labiia.records.table.mergeTitle', { count: chosenRows.length })} onClose={() => onClose()} width={520}>
      <fieldset style={groupStyle}>
        <legend>{t('labiia.records.table.mergeKeep')}</legend>
        {chosenRows.map((r) => (
          <label key={r.key} style={choiceStyle}>
            <input type="radio" name="labiia-record-kept" autoFocus={r.key === kept.guid} checked={r.key === kept.guid} onChange={() => setInto(r.key)} />
            <span>{[r.about || r.document, t('labiia.records.table.mergeRow', { count: r.record.evidence.length })].filter(Boolean).join(' · ')}</span>
          </label>
        ))}
      </fieldset>
      {conflicts.map(({ field, values }) => {
        const current = valueFor(field.guid, values)
        return (
          <fieldset key={field.guid} style={groupStyle}>
            <legend>{field.name}</legend>
            {values.map((v) => (
              <label key={JSON.stringify(v)} style={choiceStyle}>
                <input type="radio" name={`labiia-record-field-${field.guid}`} checked={v === current} onChange={() => setPicked((p) => ({ ...p, [field.guid]: JSON.stringify(v) }))} />
                <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{showValue(field, v, i18n.language)}</span>
              </label>
            ))}
          </fieldset>
        )
      })}
      <p>{t('labiia.records.table.mergeExplain')}</p>
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={() => onClose()}>{t('common.cancel')}</button>
        <button type="button" onClick={merge}>{t('labiia.records.table.mergeConfirm')}</button>
      </div>
    </Dialog>
  )
}

const groupStyle: CSSProperties = { border: 'none', padding: 0, margin: '0 0 10px' }
const choiceStyle: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '3px 0' }
