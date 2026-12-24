/**
 * The form of one record. It floats beside the document instead of covering
 * it, so passages can be read and added while it is open. An existing record
 * is saved field by field; a new one is only made on "Create record".
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { usePendingSelectionStore, type PendingSelection } from '../../stores/pending-selection-store'
import { useCheckoutLockedBy, useProjectStore } from '../../stores/project-store'
import { Icon, faXmark } from '../../components/Icon'
import { editRefused } from '../state/edit'
import type { EvidenceRef, ExtractionRecord, FieldValue, RecordType, SubjectRef } from '../state/model'
import { useLabiiaState } from '../state/store'
import { addEvidence, createRecord, removeEvidence, setFieldValues, setRecordDetails } from './edit'
import { FieldEditor } from './FieldEditor'
import { EvidenceList, pendingEvidence, pendingKey, savedEvidence, type EvidenceItem } from './RecordEvidence'
import {
  closeRecordForm, keepDraft, openNewRecord, revealRecord, takeWaitingForm, useRecordsUi, type RecordFormState
} from './records-store'
import { DeleteRecordsDialog } from './RecordsDialogs'
import { useRecordNames } from './RecordsPanel'
import { SubjectPicker } from './SubjectPicker'
import { ToCharacteristicDialog } from './ToCharacteristicDialog'
import './records.css'

const WIDTH = 360

/** Where the form was last put, while the program is open. */
let place: { x: number; y: number } | null = null

const clamp = (x: number, y: number): { x: number; y: number } => ({
  x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - 120)),
  y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - 80))
})

/** The passage selected on screen, if it is still selected there. */
function selectedNow(): PendingSelection | null {
  const { selection } = usePendingSelectionStore.getState()
  if (selection?.kind === 'text' && selection.isCurrent && !selection.isCurrent()) return null
  return selection
}

interface Draft {
  /** Undefined: the document of the first evidence. Null: nobody. */
  about?: SubjectRef | null
  values: Record<string, FieldValue>
  note: string
  selections: PendingSelection[]
  passages: EvidenceRef[]
}

export function RecordForm({ form }: { form: RecordFormState }) {
  const { t } = useTranslation()
  const types = useLabiiaState((s) => s.data.recordTypes)
  const record = useLabiiaState((s) => (form.kind === 'edit' ? s.data.records.find((r) => r.guid === form.recordGuid) : undefined))
  const [newType, setNewType] = useState(form.kind === 'new' ? form.typeGuid : '')
  const type = types.find((x) => x.guid === (form.kind === 'new' ? newType : record?.typeGuid))
  const lockedBy = useCheckoutLockedBy()
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const readOnly = !!lockedBy || newerFormat
  // The record or its type may be gone: deleted, or its creation undone.
  const gone = !type || (form.kind === 'edit' && !record)
  useEffect(() => { if (gone) closeRecordForm() }, [gone])
  if (gone) return null
  return (
    <Form
      key={record?.guid ?? 'new'}
      title={t(form.kind === 'new' ? 'labiia.records.form.newTitle' : 'labiia.records.form.title')}
      form={form} type={type} types={types} record={record} readOnly={readOnly} setType={setNewType}
    />
  )
}

function Form({ title, form, type, types, record, readOnly, setType }: {
  title: string
  form: RecordFormState
  type: RecordType
  types: RecordType[]
  record: ExtractionRecord | undefined
  readOnly: boolean
  setType: (guid: string) => void
}) {
  const { t } = useTranslation()
  const nameAbout = useRecordNames()
  const colour = useCodeStore((s) => s.findCode(type.codeGuid)?.color) ?? '#888'
  const pending = usePendingSelectionStore((s) => s.selection)
  const waiting = useRecordsUi((s) => s.waiting)
  const tableOpen = useRecordsUi((s) => !!s.table)

  const [draft, setDraftState] = useState<Draft>(() => ({
    about: form.kind === 'new' ? form.about : undefined,
    values: {},
    note: '',
    selections: form.kind === 'new' && form.selection ? [form.selection] : [],
    passages: form.kind === 'new' ? form.passages ?? [] : []
  }))
  // Read by Create in the same keystroke that saved the field being typed in.
  const latest = useRef(draft)
  const setDraft = (change: (d: Draft) => Draft): void => {
    latest.current = change(latest.current)
    setDraftState(latest.current)
  }
  const [problems, setProblems] = useState<ReadonlySet<string>>(new Set())
  const [note, setNote] = useState(record?.note ?? '')
  const [seenNote, setSeenNote] = useState(record?.note ?? '')
  if (seenNote !== (record?.note ?? '')) {
    setSeenNote(record?.note ?? '')
    setNote(record?.note ?? '')
  }
  const [picking, setPicking] = useState(false)
  const [dialog, setDialog] = useState<'delete' | 'copy' | null>(null)
  const [message, setMessage] = useState('')
  const [discarding, setDiscarding] = useState(false)
  const [at, setAt] = useState(() => clamp(place?.x ?? window.innerWidth - WIDTH - 16, place?.y ?? 96))
  const box = useRef<HTMLDivElement>(null)

  /** Whether giving this draft up would lose something. */
  const dirty = form.kind === 'new' && (
    Object.keys(draft.values).length > 0 || !!draft.note.trim() || draft.about !== form.about ||
    draft.selections.length + draft.passages.length > (form.selection ? 1 : 0) + (form.passages?.length ?? 0)
  )
  useLayoutEffect(() => { useRecordsUi.setState({ draftDirty: dirty }) }, [dirty])
  const typing = (): void => { if (form.kind === 'new') useRecordsUi.setState({ draftDirty: true }) }

  // The keyboard goes to the form; no field takes it, which would drop the passage selected in the document.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const panel = box.current
    panel?.focus({ preventScroll: true })
    return () => {
      const lost = !document.activeElement || document.activeElement === document.body || !!panel?.contains(document.activeElement)
      if (lost && before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onResize = (): void => setAt((p) => clamp(p.x, p.y))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const drag = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || (e.target as Element).closest('button, select, input')) return
    e.preventDefault()
    const from = { x: e.clientX - at.x, y: e.clientY - at.y }
    const move = (m: globalThis.PointerEvent): void => {
      place = clamp(m.clientX - from.x, m.clientY - from.y)
      setAt(place)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const about = record ? record.about : draft.about === undefined ? firstDocument(draft) : draft.about ?? undefined

  const pickAbout = (ref: SubjectRef | null): void => {
    setPicking(false)
    if (record) setRecordDetails(record.guid, { about: ref })
    else setDraft((d) => ({ ...d, about: ref }))
  }

  const commit = (fieldGuid: string, value: FieldValue | undefined): void => {
    if (record) setFieldValues([{ recordGuid: record.guid, fieldGuid, value }])
    else setDraft((d) => {
      const values = { ...d.values }
      if (value) values[fieldGuid] = value
      else delete values[fieldGuid]
      return { ...d, values }
    })
  }

  const addSelected = (): void => {
    const selection = selectedNow()
    if (!selection) return setMessage(t('labiia.records.form.selectHint'))
    if (editRefused()) return
    if (record) {
      setMessage(addEvidence(record.guid, { selection }) ? t('labiia.records.form.added') : t('labiia.records.form.alreadyThere'))
    } else if (latest.current.selections.some((s) => pendingKey(s) === pendingKey(selection))) {
      setMessage(t('labiia.records.form.alreadyThere'))
    } else {
      setDraft((d) => ({ ...d, selections: [...d.selections, selection] }))
      setMessage(t('labiia.records.form.added'))
    }
  }

  const items: EvidenceItem[] = record
    ? savedEvidence(record.evidence)
    : [...savedEvidence(draft.passages), ...draft.selections.map(pendingEvidence)]
  const removeItem = (item: EvidenceItem): void => {
    setMessage('')
    if (record) removeEvidence(record.guid, item.key)
    else setDraft((d) => ({
      ...d,
      passages: d.passages.filter((p) => p !== item.evidence),
      selections: d.selections.filter((s) => pendingKey(s) !== item.key)
    }))
  }

  const close = (): void => {
    if (dirty && !discarding) setDiscarding(true)
    else closeRecordForm()
  }

  const create = (): void => {
    if (form.kind !== 'new' || problems.size > 0) return
    const made = makeRecord(type, latest.current)
    if (!made) return
    useRecordsUi.setState({ draftDirty: false, waiting: null, form: { kind: 'edit', key: form.key, recordGuid: made } })
    revealRecord(made)
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    // Keys typed here never reach the panels or the document.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    if (e.key === 'Escape') {
      e.stopPropagation()
      if (picking) setPicking(false)
      else {
        ;(document.activeElement as HTMLElement | null)?.blur?.()
        close()
      }
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !record) {
      e.preventDefault()
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      create()
    }
  }

  const style: CSSProperties = { left: at.x, top: at.y, maxHeight: `calc(100vh - ${at.y + 12}px)` }

  return createPortal(
    <div
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-label={`${title}: ${type.name}`}
      className={`labiia-record-form${tableOpen ? ' over-table' : ''}`}
      style={style}
      data-keeps-selection
      onKeyDown={onKeyDown}
    >
      <div className="labiia-record-form-head" onPointerDown={drag}>
        <span className="color-pip" style={{ background: colour, ['--pip' as string]: colour }} />
        <span className="labiia-records-grow">{title}{record ? `: ${type.name}` : ''}</span>
        <button type="button" className="panel-header-close" onClick={close} title={t('common.close')} aria-label={t('common.close')}><Icon icon={faXmark} /></button>
      </div>

      {waiting && (
        <div role="alert" className="labiia-record-form-ask">
          <span>{t('labiia.records.form.waiting')}</span>
          <div className="labiia-records-line">
            <button type="button" className="secondary" onClick={takeWaitingForm}>{t('labiia.records.form.discard')}</button>
            <button type="button" onClick={keepDraft}>{t('labiia.records.form.keep')}</button>
          </div>
        </div>
      )}
      {discarding && (
        <div role="alert" className="labiia-record-form-ask">
          <span>{t('labiia.records.form.discardAsk')}</span>
          <div className="labiia-records-line">
            <button type="button" className="secondary" onClick={closeRecordForm}>{t('labiia.records.form.discard')}</button>
            <button type="button" onClick={() => setDiscarding(false)}>{t('labiia.records.form.keep')}</button>
          </div>
        </div>
      )}
      {readOnly && <p className="labiia-records-message">{t('labiia.records.readOnly')}</p>}

      <div className="labiia-record-form-body">
        {!record && types.length > 1 && (
          <label className="labiia-records-label">
            {t('labiia.records.form.type')}
            <select value={type.guid} onChange={(e) => { setType(e.target.value); setProblems(new Set()) }}>
              {types.map((x) => <option key={x.guid} value={x.guid}>{x.name}</option>)}
            </select>
          </label>
        )}
        {type.description && <p className="labiia-records-note">{type.description}</p>}

        <div className="labiia-records-value">
          <div className="labiia-records-fieldname">{t('labiia.records.about.label')}</div>
          <div className="labiia-records-line">
            <span className="labiia-records-grow">
              {about ? nameAbout(about) : t(!record && draft.about === undefined ? 'labiia.records.about.fromEvidence' : 'labiia.records.about.nobody')}
            </span>
            {!readOnly && !picking && <button type="button" className="labiia-records-link" onClick={() => setPicking(true)}>{t('labiia.records.about.change')}</button>}
          </div>
          {picking && <SubjectPicker current={about} onPick={pickAbout} onClose={() => setPicking(false)} />}
        </div>

        {type.fields.map((field) => (
          <FieldEditor
            key={field.guid}
            field={field}
            value={(record ? record.values : draft.values)[field.guid]}
            readOnly={readOnly}
            onTyping={typing}
            onCommit={(value) => commit(field.guid, value)}
            onProblem={(problem) => setProblems((was) => {
              if (was.has(field.guid) === problem) return was
              const next = new Set(was)
              if (problem) next.add(field.guid)
              else next.delete(field.guid)
              return next
            })}
          />
        ))}

        <div className="labiia-records-value">
          <div className="labiia-records-fieldname">{t('labiia.records.form.evidence')}</div>
          {items.length === 0 && <p className="labiia-records-note">{t('labiia.records.form.noEvidence')}</p>}
          <EvidenceList items={items} readOnly={readOnly} onRemove={removeItem} onGone={() => setMessage(t('labiia.records.form.cantOpen'))} />
          <button
            type="button"
            className="secondary"
            disabled={readOnly || !pending}
            title={pending ? undefined : t('labiia.records.form.selectHint')}
            onMouseDown={(e) => e.preventDefault()} // keeps the passage selected
            onClick={addSelected}
          >
            {t('labiia.records.form.addSelected')}
          </button>
          {message && <p role="status" className="labiia-records-note">{message}</p>}
        </div>

        <label className="labiia-records-label">
          {t('labiia.records.form.note')}
          <textarea
            rows={2}
            readOnly={readOnly}
            value={record ? note : draft.note}
            onChange={(e) => {
              const text = e.target.value
              if (record) setNote(text)
              else setDraft((d) => ({ ...d, note: text }))
            }}
            onBlur={() => { if (record && note !== (record.note ?? '')) setRecordDetails(record.guid, { note }) }}
          />
        </label>
      </div>

      <div className="labiia-record-form-foot">
        {record ? (
          <>
            <button type="button" className="secondary" disabled={readOnly || type.fields.length === 0} onClick={() => { if (!editRefused()) setDialog('copy') }}>{t('labiia.records.copy.menu')}</button>
            <button type="button" className="secondary" disabled={readOnly} onClick={() => { if (!editRefused()) setDialog('delete') }}>{t('common.delete')}</button>
            <button type="button" className="secondary" disabled={readOnly} onClick={() => openNewRecord({ typeGuid: type.guid })}>{t('labiia.records.panel.new')}</button>
          </>
        ) : (
          <>
            <button type="button" className="secondary" onClick={close}>{t('common.cancel')}</button>
            <button type="button" disabled={readOnly || problems.size > 0} title={t('labiia.records.form.createHint')} onClick={create}>{t('labiia.records.form.create')}</button>
          </>
        )}
      </div>

      {dialog === 'delete' && record && (
        <DeleteRecordsDialog guids={[record.guid]} nameOf={(r) => nameAbout(r.about) || type.name} onClose={() => setDialog(null)} />
      )}
      {dialog === 'copy' && record && <ToCharacteristicDialog typeGuid={type.guid} recordGuid={record.guid} onClose={() => setDialog(null)} />}
    </div>,
    document.body
  )
}

function firstDocument(draft: Draft): SubjectRef | undefined {
  const sourceGuid = draft.passages[0]?.sourceGuid ?? draft.selections[0]?.sourceGuid
  return sourceGuid ? { kind: 'document', sourceGuid } : undefined
}

/** A passage of text or of survey answers, known by its place; an area of a
 *  page or a stretch of a recording can only be marked as it was selected. */
function placesOf(selection: PendingSelection): EvidenceRef[] | null {
  const at = { sourceGuid: selection.sourceGuid, selectionGuid: '' }
  if (selection.kind === 'text' && !selection.timeRange) return [{ ...at, start: selection.startCp, end: selection.endCp, text: selection.selectedText }]
  if (selection.kind !== 'survey-cell') return null
  return selection.cells.map((c) => ({ ...at, start: c.start, end: c.end, text: c.selectedText, surveyCell: { respondentId: c.respondentId, questionId: c.questionId } }))
}

/** Makes the record with all its evidence, in one step of Undo. */
function makeRecord(type: RecordType, draft: Draft): string | null {
  const passages = [...draft.passages]
  const others: PendingSelection[] = []
  for (const selection of draft.selections) {
    const places = placesOf(selection)
    if (places) passages.push(...places)
    else others.push(selection)
  }
  const about = draft.about === undefined ? firstDocument(draft) : draft.about
  const values = Object.fromEntries(type.fields.flatMap((f) => (draft.values[f.guid] ? [[f.guid, draft.values[f.guid]]] : [])))
  const made = createRecord({
    typeGuid: type.guid, values, note: draft.note, passages,
    ...(about ? { about } : {}), ...(others[0] ? { selection: others[0] } : {})
  })
  if (!made) return null
  for (const selection of others.slice(1)) addEvidence(made, { selection })
  if (about === null) setRecordDetails(made, { about: null })
  return made
}
