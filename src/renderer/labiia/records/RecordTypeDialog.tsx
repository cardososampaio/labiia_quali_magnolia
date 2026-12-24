/**
 * Making and changing a record type: what each record of it asks. Nothing
 * changes until Save; a field taken out or given another kind says first how
 * many records it touches.
 */
import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { useCodeColourPresets } from '../../utils/code-colours'
import { generateGuid } from '../../utils/guid'
import { Icon, faChevronDown, faChevronUp, faPlus, faXmark } from '../../components/Icon'
import type { FieldDef, FieldType } from '../state/model'
import { useLabiiaState } from '../state/store'
import { createRecordType, updateRecordType } from './edit'
import { copiedFields, draftProblems, movedField, recordsNotFitting, recordsUsing } from './record-type-model'
import { closeRecordTypes, openNewRecord, openRecordsPanel, type NewRecordRequest } from './records-store'
import { DialogButtons, RecordsDialog } from './RecordsDialog'

const TYPES: FieldType[] = ['text', 'longtext', 'date', 'numeric', 'list']
const FIELD_DRAG = 'application/x-labiia-record-field'

/** A field being edited: the options as typed, one a line. */
type Row = Omit<FieldDef, 'listOptions'> & { options: string; removed?: boolean }

const toRow = ({ listOptions, ...field }: FieldDef): Row => ({ ...field, options: (listOptions ?? []).join('\n') })
const toField = ({ options, removed: _removed, ...row }: Row): FieldDef => ({
  ...row,
  ...(row.type === 'list' ? { listOptions: options.split('\n').map((o) => o.trim()).filter(Boolean) } : {})
})
const blankRow = (): Row => ({ guid: generateGuid(), name: '', type: 'text', cardinality: 'one', options: '' })

export function RecordTypeDialog({ typeGuid, then }: { typeGuid?: string; then?: NewRecordRequest }) {
  const { t } = useTranslation()
  const types = useLabiiaState((s) => s.data.recordTypes)
  const records = useLabiiaState((s) => s.data.records)
  const type = types.find((x) => x.guid === typeGuid)
  const colours = useCodeColourPresets()
  const [start] = useState(() => {
    const code = type && useCodeStore.getState().findCode(type.codeGuid)
    return {
      name: type?.name ?? '',
      description: type?.description ?? '',
      color: code?.color ?? colours[(types.length * 2 + 1) % colours.length],
      rows: type ? type.fields.map(toRow) : [blankRow()]
    }
  })
  const [name, setName] = useState(start.name)
  const [description, setDescription] = useState(start.description)
  const [color, setColor] = useState(start.color)
  const [rows, setRows] = useState<Row[]>(start.rows)
  const [discarding, setDiscarding] = useState(false)
  const [dragged, setDragged] = useState<number | null>(null)

  // The type may be taken away (Undo) while it is being edited.
  const gone = !!typeGuid && !type
  useEffect(() => { if (gone) closeRecordTypes() }, [gone])

  const known = useMemo(() => new Set(type?.fields.map((f) => f.guid) ?? []), [type])
  const kept = rows.filter((r) => !r.removed)
  // A new blank field nobody touched is not asked to be named.
  const meant = kept.filter((r) => known.has(r.guid) || r.name.trim() || r.options.trim() || r.description?.trim())
  const fields = meant.map(toField)
  const problems = draftProblems(name, fields)
  const dirty = name !== start.name || description !== start.description || color !== start.color || JSON.stringify(rows) !== JSON.stringify(start.rows)
  const sameName = types.find((x) => x.guid !== typeGuid && x.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase())
  const others = types.filter((x) => x.guid !== typeGuid && x.fields.length > 0)

  if (gone) return null

  const change = (guid: string, patch: Partial<Row>): void => {
    setRows((all) => all.map((r) => (r.guid === guid ? { ...r, ...patch } : r)))
    setDiscarding(false)
  }
  const move = (from: number, to: number): void => setRows((all) => movedField(all, from, to))
  const remove = (row: Row): void => {
    if (known.has(row.guid)) change(row.guid, { removed: true })
    else setRows((all) => all.filter((r) => r.guid !== row.guid))
  }
  const close = (): void => {
    if (dirty && !discarding) setDiscarding(true)
    else closeRecordTypes()
  }
  const save = (): void => {
    if (problems.length) return
    const draft = { name, description, color, fields }
    if (type) updateRecordType(type.guid, draft)
    else {
      const made = createRecordType(draft)
      if (!made) return
      closeRecordTypes()
      if (then) openNewRecord({ ...then, typeGuid: made })
      else openRecordsPanel()
      return
    }
    closeRecordTypes()
  }

  const dropOn = (index: number, e: DragEvent): void => {
    if (dragged === null || !e.dataTransfer.types.includes(FIELD_DRAG)) return
    e.preventDefault()
    move(dragged, index)
    setDragged(null)
  }

  return (
    <RecordsDialog title={t(type ? 'labiia.records.type.edit' : 'labiia.records.type.new')} onClose={close} width={620}>
      <div className="labiia-records-scroll">
        <div className="labiia-records-pair">
          <label className="labiia-records-label labiia-records-grow">
            {t('labiia.records.type.name')}
            <input type="text" value={name} autoFocus onChange={(e) => { setName(e.target.value); setDiscarding(false) }} />
          </label>
        </div>
        {sameName && <p role="status" className="labiia-records-note">{t('labiia.records.type.nameExists', { name: sameName.name })}</p>}
        <label className="labiia-records-label">
          {t('labiia.records.type.description')}
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <fieldset className="labiia-records-swatches">
          <legend>{t('labiia.records.type.colour')}</legend>
          {colours.map((c) => (
            <button
              key={c}
              type="button"
              className={`labiia-records-swatch${c === color ? ' current' : ''}`}
              style={{ background: c }}
              aria-label={c}
              aria-pressed={c === color}
              onClick={() => setColor(c)}
            />
          ))}
        </fieldset>

        <h3 className="labiia-records-heading">{t('labiia.records.type.fields')}</h3>
        {others.length > 0 && (
          <label className="labiia-records-line">
            {t('labiia.records.type.copyFrom')}
            <select
              value=""
              onChange={(e) => {
                const from = others.find((x) => x.guid === e.target.value)
                if (!from) return
                setRows((all) => {
                  const live = all.filter((r) => r.removed || r.name.trim() || r.options.trim() || known.has(r.guid))
                  return [...live, ...copiedFields(live.map(toField), from.fields, generateGuid).slice(live.length).map(toRow)]
                })
              }}
            >
              <option value="">{t('labiia.records.type.copyChoose')}</option>
              {others.map((x) => <option key={x.guid} value={x.guid}>{x.name}</option>)}
            </select>
          </label>
        )}
        <ol className="labiia-records-fields">
          {rows.map((row, i) => {
            const label = row.name.trim() || t('labiia.records.type.unnamed', { number: i + 1 })
            if (row.removed) {
              const used = recordsUsing(records, typeGuid ?? '', row.guid)
              return (
                <li key={row.guid} className="labiia-records-field removed">
                  <span className="labiia-records-grow">
                    {t('labiia.records.type.willRemove', { name: label })}
                    {used > 0 && <strong> {t('labiia.records.type.removeUsed', { count: used })}</strong>}
                  </span>
                  <button type="button" className="secondary" onClick={() => change(row.guid, { removed: false })}>{t('labiia.records.type.keep')}</button>
                </li>
              )
            }
            const misfits = known.has(row.guid) ? recordsNotFitting(records, typeGuid ?? '', toField(row)) : 0
            return (
              <li
                key={row.guid}
                className="labiia-records-field"
                onDragOver={(e) => { if (e.dataTransfer.types.includes(FIELD_DRAG)) e.preventDefault() }}
                onDrop={(e) => dropOn(i, e)}
              >
                <div className="labiia-records-line">
                  <span
                    className="labiia-records-grip"
                    draggable
                    title={t('labiia.records.type.drag')}
                    aria-hidden="true"
                    onDragStart={(e) => { setDragged(i); e.dataTransfer.setData(FIELD_DRAG, row.guid); e.dataTransfer.effectAllowed = 'move' }}
                    onDragEnd={() => setDragged(null)}
                  >⋮⋮</span>
                  <input
                    type="text"
                    className="labiia-records-grow"
                    aria-label={t('labiia.records.type.fieldName', { number: i + 1 })}
                    placeholder={t('labiia.records.type.fieldNameHint')}
                    value={row.name}
                    onChange={(e) => change(row.guid, { name: e.target.value })}
                  />
                  <select aria-label={t('labiia.records.type.kindOf', { name: label })} value={row.type} onChange={(e) => change(row.guid, { type: e.target.value as FieldType })}>
                    {TYPES.map((k) => <option key={k} value={k}>{t(`labiia.records.type.kind.${k}`)}</option>)}
                  </select>
                  <button type="button" className="secondary labiia-records-icon" disabled={i === 0} aria-label={t('labiia.records.type.up', { name: label })} title={t('labiia.records.type.up', { name: label })} onClick={() => move(i, i - 1)}><Icon icon={faChevronUp} /></button>
                  <button type="button" className="secondary labiia-records-icon" disabled={i === rows.length - 1} aria-label={t('labiia.records.type.down', { name: label })} title={t('labiia.records.type.down', { name: label })} onClick={() => move(i, i + 1)}><Icon icon={faChevronDown} /></button>
                  <button type="button" className="secondary labiia-records-icon" aria-label={t('labiia.records.type.remove', { name: label })} title={t('labiia.records.type.remove', { name: label })} onClick={() => remove(row)}><Icon icon={faXmark} /></button>
                </div>
                <label className="labiia-records-check">
                  <input type="checkbox" checked={row.cardinality === 'many'} onChange={(e) => change(row.guid, { cardinality: e.target.checked ? 'many' : 'one' })} />
                  {t('labiia.records.type.many')}
                </label>
                {row.type === 'list' && (
                  <label className="labiia-records-label">
                    {t('labiia.records.type.options')}
                    <textarea rows={3} value={row.options} onChange={(e) => change(row.guid, { options: e.target.value })} />
                  </label>
                )}
                <label className="labiia-records-label">
                  {t('labiia.records.type.instruction')}
                  <input type="text" value={row.description ?? ''} onChange={(e) => change(row.guid, { description: e.target.value })} />
                </label>
                {misfits > 0 && <p role="status" className="labiia-records-warning">{t('labiia.records.type.misfits', { count: misfits })}</p>}
              </li>
            )
          })}
        </ol>
        <button type="button" className="secondary" onClick={() => setRows((all) => [...all, blankRow()])}>
          <Icon icon={faPlus} /> {t('labiia.records.type.addField')}
        </button>
      </div>
      {problems.length > 0 && (name !== start.name || dirty) && (
        <p role="status" className="labiia-records-warning">{problems.map((p) => t(`labiia.records.type.problem.${p}`)).join(' ')}</p>
      )}
      {discarding && <p role="alert" className="labiia-records-warning">{t('labiia.records.type.discardAsk')}</p>}
      <DialogButtons
        cancel={discarding ? t('common.discardChanges') : t('common.cancel')}
        onCancel={close}
        label={type ? t('common.save') : t('common.create')}
        disabled={problems.length > 0}
        onConfirm={save}
      />
    </RecordsDialog>
  )
}
