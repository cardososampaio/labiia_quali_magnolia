/** Deleting records or a type, and making several records one. */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ExtractionRecord, FieldDef, FieldValue, RecordType } from '../state/model'
import { useLabiiaState } from '../state/store'
import { conflictsOf, deleteRecords, deleteRecordType, mergeRecords } from './edit'
import { showValue } from './field-values'
import { lostWith, summaryOf } from './records-panel-model'
import { DialogButtons, RecordsDialog } from './RecordsDialog'

export function DeleteRecordsDialog({ guids, nameOf, onClose }: {
  guids: string[]
  /** What one record is called, for the title. */
  nameOf: (record: ExtractionRecord) => string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const records = useLabiiaState((s) => s.data.records)
  const chosen = records.filter((r) => guids.includes(r.guid))
  const lost = lostWith(chosen)
  useEffect(() => { if (chosen.length === 0) onClose() }, [chosen.length, onClose])
  if (chosen.length === 0) return null
  return (
    <RecordsDialog
      title={chosen.length === 1 ? t('labiia.records.delete.oneTitle', { name: nameOf(chosen[0]) }) : t('labiia.records.delete.manyTitle', { count: chosen.length })}
      onClose={onClose}
    >
      <p>{t('labiia.records.delete.goes', {
        records: t('labiia.records.count', { count: lost.records }),
        values: t('labiia.records.delete.values', { count: lost.values }),
        passages: t('labiia.records.delete.passages', { count: lost.passages })
      })}</p>
      <p className="labiia-records-note">{t('labiia.records.delete.stays')}</p>
      <DialogButtons cancel={t('common.cancel')} onCancel={onClose} label={t('common.delete')} danger onConfirm={() => { deleteRecords(guids); onClose() }} />
    </RecordsDialog>
  )
}

export function DeleteTypeDialog({ typeGuid, onClose }: { typeGuid: string; onClose: () => void }) {
  const { t } = useTranslation()
  const type = useLabiiaState((s) => s.data.recordTypes.find((x) => x.guid === typeGuid))
  const records = useLabiiaState((s) => s.data.records)
  useEffect(() => { if (!type) onClose() }, [type, onClose])
  if (!type) return null
  const lost = lostWith(records.filter((r) => r.typeGuid === type.guid))
  return (
    <RecordsDialog title={t('labiia.records.delete.typeTitle', { name: type.name })} onClose={onClose}>
      <p>{t('labiia.records.delete.typeGoes', {
        records: t('labiia.records.count', { count: lost.records }),
        passages: t('labiia.records.delete.passages', { count: lost.passages })
      })}</p>
      <p className="labiia-records-note">{t('labiia.records.delete.stays')}</p>
      <DialogButtons cancel={t('common.cancel')} onCancel={onClose} label={t('common.delete')} danger onConfirm={() => { deleteRecordType(type.guid); onClose() }} />
    </RecordsDialog>
  )
}

interface Choice { key: string; label: string; value: FieldValue }

/** What a field in conflict may say: each of the answers, and, where several
 *  values fit, all of them together. */
function choicesFor(field: FieldDef, values: FieldValue[], language: string, together: string): Choice[] {
  const choices = values.map((value) => ({ key: JSON.stringify(value), label: showValue(field, value, language), value }))
  const filled = values.flatMap((v) => (v.state === 'filled' ? v.values : []))
  if (field.cardinality === 'many' && values.filter((v) => v.state === 'filled').length > 1) {
    const value: FieldValue = { state: 'filled', values: [...new Set(filled)] }
    choices.unshift({ key: JSON.stringify(value), label: `${together}: ${showValue(field, value, language)}`, value })
  }
  return choices
}

export function MergeRecordsDialog({ guids, into, nameOf, onClose }: {
  guids: string[]
  into: string
  nameOf: (record: ExtractionRecord) => string
  /** The record that stayed, when they were merged. */
  onClose: (kept?: string) => void
}) {
  const records = useLabiiaState((s) => s.data.records)
  const types = useLabiiaState((s) => s.data.recordTypes)
  const chosen = records.filter((r) => guids.includes(r.guid))
  const type: RecordType | undefined = types.find((x) => x.guid === chosen[0]?.typeGuid)
  const gone = chosen.length < 2 || !type
  useEffect(() => { if (gone) onClose() }, [gone, onClose])
  if (gone) return null
  return <Merge chosen={chosen} type={type} into={into} nameOf={nameOf} onClose={onClose} />
}

function Merge({ chosen, type, into, nameOf, onClose }: {
  chosen: ExtractionRecord[]
  type: RecordType
  into: string
  nameOf: (record: ExtractionRecord) => string
  onClose: (kept?: string) => void
}) {
  const { t, i18n } = useTranslation()
  const [kept, setKept] = useState(into)
  const [picks, setPicks] = useState<Record<string, string>>({})
  const main = chosen.find((r) => r.guid === kept) ?? chosen[0]
  const conflicts = conflictsOf(chosen, type.fields).map(({ field, values }) => {
    const choices = choicesFor(field, values, i18n.language, t('labiia.records.merge.together'))
    // Unless told otherwise: all of them where several fit, else what the main record says.
    const own = field.cardinality === 'many' ? undefined : JSON.stringify(main.values[field.guid])
    const key = choices.some((c) => c.key === picks[field.guid]) ? picks[field.guid] : choices.find((c) => c.key === own)?.key ?? choices[0].key
    return { field, choices, key }
  })
  const abouts = new Set(chosen.filter((r) => r.about).map((r) => JSON.stringify(r.about)))

  return (
    <RecordsDialog title={t('labiia.records.merge.title', { count: chosen.length })} onClose={() => onClose()} width={520}>
      <div className="labiia-records-scroll">
        <fieldset className="labiia-records-choices">
          <legend>{t('labiia.records.merge.which')}</legend>
          {chosen.map((r) => (
            <label key={r.guid}>
              <input type="radio" name="labiia-record-kept" checked={main.guid === r.guid} onChange={() => setKept(r.guid)} />
              <span className="labiia-records-grow">{nameOf(r)}</span>
              <span className="labiia-records-note">{summaryOf(r, type, i18n.language)}</span>
            </label>
          ))}
        </fieldset>
        {conflicts.map(({ field, choices, key }) => (
          <fieldset key={field.guid} className="labiia-records-choices">
            <legend>{t('labiia.records.merge.conflict', { name: field.name })}</legend>
            {choices.map((c) => (
              <label key={c.key}>
                <input type="radio" name={`labiia-record-field-${field.guid}`} checked={c.key === key} onChange={() => setPicks((p) => ({ ...p, [field.guid]: c.key }))} />
                <span className="labiia-records-grow">{c.label}</span>
              </label>
            ))}
          </fieldset>
        ))}
        {conflicts.length === 0 && <p className="labiia-records-note">{t('labiia.records.merge.noConflict')}</p>}
        {abouts.size > 1 && <p role="status" className="labiia-records-warning">{t('labiia.records.merge.differentAbout', { name: nameOf(main) })}</p>}
        <p>{t('labiia.records.merge.explain')}</p>
      </div>
      <DialogButtons
        cancel={t('common.cancel')}
        onCancel={() => onClose()}
        label={t('labiia.records.merge.apply')}
        onConfirm={() => {
          const values = Object.fromEntries(conflicts.map((c) => [c.field.guid, c.choices.find((x) => x.key === c.key)!.value]))
          if (mergeRecords(chosen.map((r) => r.guid), main.guid, values)) onClose(main.guid)
          else onClose()
        }}
      />
    </RecordsDialog>
  )
}
