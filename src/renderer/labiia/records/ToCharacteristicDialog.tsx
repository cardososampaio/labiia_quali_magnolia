/**
 * Copying a field of a record, or of every record of a type, to whom each is
 * about, as a characteristic. What would happen is said before it does.
 */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useTagStore } from '../../stores/tag-store'
import { applyEdits } from '../attributes/attribute-grid-actions'
import { createValueIndex } from '../attributes/attribute-grid-model'
import { valueKey } from '../attributes/subjects'
import { useLabiiaState } from '../state/store'
import { canEditProject, ensureAttributes } from '../tabular-import/attributes'
import { attributeTypeFor, planToCharacteristic, takes } from './to-characteristic'
import { DialogButtons, RecordsDialog } from './RecordsDialog'

const NEW = 'new'

export function ToCharacteristicDialog({ typeGuid, recordGuid, onClose }: {
  typeGuid: string
  /** The record it was asked from; without one, the whole type. */
  recordGuid?: string
  onClose: (copied?: number) => void
}) {
  const { t } = useTranslation()
  const type = useLabiiaState((s) => s.data.recordTypes.find((x) => x.guid === typeGuid))
  const records = useLabiiaState((s) => s.data.records)
  const meta = useLabiiaState((s) => s.data.attributeMeta)
  const categories = useTagStore((s) => s.categories)
  const tags = useTagStore((s) => s.tags)
  const [fieldGuid, setField] = useState(() => type?.fields[0]?.guid ?? '')
  const [chosen, setChosen] = useState<string | null>(null)
  const [newName, setNewName] = useState<string | null>(null)
  const [onlyThis, setOnlyThis] = useState(!!recordGuid)

  const field = type?.fields.find((f) => f.guid === fieldGuid) ?? type?.fields[0]
  const index = useMemo(() => createValueIndex()(tags), [tags])
  if (!type || !field) return null

  const isBoolean = (guid: string): boolean => meta[guid]?.display === 'boolean'
  const usable = categories.filter((c) => takes({ type: c.type, boolean: isBoolean(c.guid) }, field.type))
  const sameName = usable.find((c) => valueKey(c.name) === valueKey(field.name))
  const picked = chosen !== null && (chosen === NEW || usable.some((c) => c.guid === chosen)) ? chosen : sameName?.guid ?? NEW
  const name = newName ?? field.name
  const taken = picked === NEW ? categories.find((c) => valueKey(c.name) === valueKey(name)) : undefined
  const attribute = picked === NEW ? undefined : picked

  const scope = records.filter((r) => r.typeGuid === type.guid && (!onlyThis || r.guid === recordGuid))
  const target = {
    guid: attribute ?? NEW,
    values: (attribute && index.get(attribute)?.values) || new Map<string, string[]>(),
    known: (attribute && index.get(attribute)?.known) || new Map<string, string>(),
    many: attribute ? meta[attribute]?.cardinality !== 'one' : field.cardinality === 'many',
    absent: (attribute && meta[attribute]?.absent) || {},
    appliesTo: attribute ? meta[attribute]?.appliesTo : undefined
  }
  const plan = planToCharacteristic(scope, field, target)
  const blocked = picked === NEW && (!name.trim() || !!taken)

  const apply = (): void => {
    if (blocked || plan.edits.length === 0 || !canEditProject()) return
    let guid = attribute
    if (!guid) {
      const kind = attributeTypeFor(field.type)
      guid = ensureAttributes([{ name: name.trim(), type: kind, cardinality: field.cardinality }])[0]
      if (kind === 'list') useTagStore.getState().updateCategoryListOptions(guid, [...(field.listOptions ?? [])])
    }
    const into = guid
    if (applyEdits(plan.edits.map((e) => ({ ...e, categoryGuid: into })), 'fill')) onClose(plan.edits.length)
  }

  const notes = (['replaced', 'conflicting', 'unchanged', 'empty', 'noSubject'] as const).filter((k) => plan[k] > 0)

  return (
    <RecordsDialog title={t('labiia.records.copy.title')} onClose={() => onClose()} width={460}>
      <label className="labiia-records-label">
        {t('labiia.records.copy.field')}
        <select value={field.guid} autoFocus onChange={(e) => { setField(e.target.value); setChosen(null); setNewName(null) }}>
          {type.fields.map((f) => <option key={f.guid} value={f.guid}>{f.name}</option>)}
        </select>
      </label>
      <label className="labiia-records-label">
        {t('labiia.records.copy.attribute')}
        <select value={picked} onChange={(e) => setChosen(e.target.value)}>
          {usable.map((c) => <option key={c.guid} value={c.guid}>{c.name}</option>)}
          <option value={NEW}>{t('labiia.records.copy.newAttribute')}</option>
        </select>
      </label>
      {picked === NEW && (
        <label className="labiia-records-label">
          {t('labiia.records.copy.newName')}
          <input type="text" value={name} onChange={(e) => setNewName(e.target.value)} />
        </label>
      )}
      {taken && <p role="alert" className="labiia-records-warning">{t('labiia.records.copy.nameTaken', { name: taken.name })}</p>}
      {recordGuid && (
        <fieldset className="labiia-records-choices">
          <legend>{t('labiia.records.copy.scope')}</legend>
          <label><input type="radio" name="labiia-record-scope" checked={onlyThis} onChange={() => setOnlyThis(true)} />{t('labiia.records.copy.thisRecord')}</label>
          <label><input type="radio" name="labiia-record-scope" checked={!onlyThis} onChange={() => setOnlyThis(false)} />{t('labiia.records.copy.allRecords', { name: type.name })}</label>
        </fieldset>
      )}
      <div role="status">
        <p>{t('labiia.records.copy.will', { count: plan.edits.length })}</p>
        {notes.map((k) => (
          <p key={k} className={k === 'replaced' || k === 'conflicting' ? 'labiia-records-warning' : 'labiia-records-note'}>
            {t(`labiia.records.copy.${k}`, { count: plan[k] })}
          </p>
        ))}
      </div>
      <DialogButtons cancel={t('common.cancel')} onCancel={() => onClose()} label={t('labiia.records.copy.apply')} disabled={blocked || plan.edits.length === 0} onConfirm={apply} />
    </RecordsDialog>
  )
}
