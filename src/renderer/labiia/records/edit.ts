/**
 * Making and changing extraction records and their types. A type has a code
 * of its own, under the reserved top-level code of records, which marks its
 * evidence in the documents. Each function here is one operation: one Undo,
 * one entry in the history.
 */
import type { Code } from '../../models/types'
import type { PendingSelection } from '../../stores/pending-selection-store'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { generateGuid } from '../../utils/guid'
import { editLabiia, editRefused, recordEvent } from '../state/edit'
import type { EvidenceRef, ExtractionRecord, FieldDef, FieldValue, RecordType, SubjectRef } from '../state/model'
import { labiiaData } from '../state/store'
import { ensureRoot } from '../system-codes/roots'
import { markEvidence, markPassages, placeOf, unmarkUnused } from './evidence'

const COLOURS = ['#7a5195', '#bc5090', '#2f7f86', '#a05d2c', '#4f6d3a', '#b0413e', '#3f5f9e', '#8a7a2a']

export const typeOf = (guid: string): RecordType | undefined => labiiaData().recordTypes.find((t) => t.guid === guid)
export const recordOf = (guid: string): ExtractionRecord | undefined => labiiaData().records.find((r) => r.guid === guid)

const codeOfType = (): Map<string, string> => new Map(labiiaData().recordTypes.map((t) => [t.guid, t.codeGuid]))
const typeTarget = (typeGuid: string): { guid: string; name?: string } => ({ guid: typeGuid, name: typeOf(typeGuid)?.name })

/** A type whose code was lost (a file edited elsewhere) gets it back, so its evidence goes on being known as such. */
function ensureTypeCode(type: RecordType): string {
  const store = useCodeStore.getState()
  if (type.codeGuid && store.findCode(type.codeGuid)) return type.codeGuid
  const root = ensureRoot('records')
  const guid = useCodeStore.getState().addCode(type.name, COLOURS[root.children.length % COLOURS.length], root.guid)
  editLabiia(({ recordTypes }) => ({ recordTypes: recordTypes.map((t) => (t.guid === type.guid ? { ...t, codeGuid: guid } : t)) }))
  return guid
}

export type TypeDraft = Pick<RecordType, 'name' | 'description' | 'fields'> & { color?: string }

function tidy(draft: TypeDraft): Pick<RecordType, 'name' | 'description' | 'fields'> {
  const description = draft.description?.trim()
  return {
    name: draft.name.trim(), ...(description ? { description } : {}),
    fields: draft.fields.filter((f) => f.name.trim()).map((f): FieldDef => {
      const { description: about, listOptions, ...rest } = f
      const options = f.type === 'list' ? [...new Set((listOptions ?? []).map((o) => o.trim()).filter(Boolean))] : undefined
      return { ...rest, name: f.name.trim(), ...(about?.trim() ? { description: about.trim() } : {}), ...(options ? { listOptions: options } : {}) }
    })
  }
}

export function createRecordType(draft: TypeDraft): string | null {
  if (!draft.name.trim() || editRefused()) return null
  const type = tidy(draft)
  const root = ensureRoot('records')
  const codeGuid = useCodeStore.getState().addCode(type.name, draft.color ?? COLOURS[root.children.length % COLOURS.length], root.guid)
  const guid = generateGuid()
  editLabiia(({ recordTypes }) => ({ recordTypes: [...recordTypes, { guid, codeGuid, ...type }] }))
  recordEvent({ scope: 'recordType', action: 'create', target: { guid, name: type.name }, counts: { fields: type.fields.length } })
  return guid
}

/** Changes a type. What records say in a field that is taken out goes with it. */
export function updateRecordType(guid: string, draft: TypeDraft): void {
  const before = typeOf(guid)
  if (!before || !draft.name.trim() || editRefused()) return
  const type = tidy(draft)
  const codeGuid = ensureTypeCode(before)
  if (type.name !== before.name) useCodeStore.getState().renameCode(codeGuid, type.name)
  if (draft.color && draft.color !== useCodeStore.getState().findCode(codeGuid)?.color) useCodeStore.getState().recolorCode(codeGuid, draft.color)
  const kept = new Set(type.fields.map((f) => f.guid))
  const gone = before.fields.filter((f) => !kept.has(f.guid))
  editLabiia(({ recordTypes, records }) => ({
    recordTypes: recordTypes.map((t) => (t.guid === guid ? { guid, codeGuid, ...type } : t)),
    ...(gone.length ? {
      records: records.map((r) => (r.typeGuid === guid && gone.some((f) => f.guid in r.values)
        ? { ...r, values: Object.fromEntries(Object.entries(r.values).filter(([f]) => kept.has(f))) } : r))
    } : {})
  }))
  recordEvent({
    scope: 'recordType', action: type.name !== before.name ? 'rename' : 'properties', target: { guid, name: type.name },
    ...(type.name !== before.name ? { before: before.name, after: type.name } : {}), counts: { fields: type.fields.length }
  })
}

/** The type, its records and the marks of their evidence; the documents stay. */
export function deleteRecordType(guid: string): void {
  const type = typeOf(guid)
  if (!type || editRefused()) return
  const count = labiiaData().records.filter((r) => r.typeGuid === guid).length
  if (useCodeStore.getState().findCode(type.codeGuid)) useCodeStore.getState().removeCode(type.codeGuid)
  editLabiia(({ recordTypes, records }) => ({ recordTypes: recordTypes.filter((t) => t.guid !== guid), records: records.filter((r) => r.typeGuid !== guid) }))
  recordEvent({ scope: 'recordType', action: 'delete', target: { guid, name: type.name }, counts: { records: count } })
}

export interface NewRecord {
  typeGuid: string
  about?: SubjectRef
  values?: Record<string, FieldValue>
  note?: string
  origin?: ExtractionRecord['origin']
  /** What is selected in a document, or passages known by their place. */
  selection?: PendingSelection
  passages?: EvidenceRef[]
}

/** A new record. Without saying whom it is about, it is about the document of its first evidence. */
export function createRecord(from: NewRecord): string | null {
  const type = typeOf(from.typeGuid)
  if (!type || editRefused()) return null
  const codeGuid = ensureTypeCode(type)
  const evidence = distinct([
    ...(from.selection ? markEvidence(from.selection, codeGuid) : []),
    ...(from.passages?.length ? markPassages(from.passages, codeGuid) : [])
  ])
  const about = from.about ?? (evidence[0] ? { kind: 'document' as const, sourceGuid: evidence[0].sourceGuid } : undefined)
  const createdBy = usePreferencesStore.getState().userName.trim()
  const note = from.note?.trim()
  const record: ExtractionRecord = {
    guid: generateGuid(), typeGuid: type.guid, ...(about ? { about } : {}), values: from.values ?? {}, evidence, ...(note ? { note } : {}),
    ...(createdBy ? { createdBy } : {}), createdAt: new Date().toISOString(), origin: from.origin ?? 'manual'
  }
  editLabiia(({ records }) => ({ records: [...records, record] }))
  recordEvent({ scope: 'record', action: 'create', target: typeTarget(type.guid), counts: { records: 1, passages: evidence.length }, ...(from.origin === 'ai' ? { origin: 'ai' as const } : {}) })
  return record.guid
}

const distinct = (list: EvidenceRef[]): EvidenceRef[] => [...new Map(list.map((e) => [e.selectionGuid, e])).values()]

function change(guids: ReadonlySet<string>, to: (r: ExtractionRecord) => ExtractionRecord): number {
  let changed = 0
  const modifiedAt = new Date().toISOString()
  editLabiia(({ records }) => {
    const next = records.map((r) => {
      if (!guids.has(r.guid)) return r
      const now = to(r)
      if (now === r) return r
      changed++
      return { ...now, modifiedAt }
    })
    return changed ? { records: next } : undefined
  })
  return changed
}

const sameValue = (a: FieldValue | undefined, b: FieldValue | undefined): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Fills in cells of any number of records, in one change. `value` missing empties the cell. */
export function setFieldValues(cells: readonly { recordGuid: string; fieldGuid: string; value?: FieldValue }[]): number {
  if (cells.length === 0 || editRefused()) return 0
  const byRecord = new Map<string, Map<string, FieldValue | undefined>>()
  for (const c of cells) {
    const fields = byRecord.get(c.recordGuid) ?? new Map<string, FieldValue | undefined>()
    const empty = c.value?.state === 'filled' && c.value.values.every((v) => !v.trim())
    fields.set(c.fieldGuid, empty ? undefined : c.value)
    byRecord.set(c.recordGuid, fields)
  }
  let filled = 0
  const changed = change(new Set(byRecord.keys()), (r) => {
    const fields = [...byRecord.get(r.guid)!].filter(([f, v]) => !sameValue(r.values[f], v))
    if (fields.length === 0) return r
    filled += fields.length
    const values = { ...r.values }
    for (const [f, v] of fields) { if (v) values[f] = v; else delete values[f] }
    return { ...r, values }
  })
  if (changed) recordEvent({ scope: 'record', action: 'values', target: byRecord.size === 1 ? typeTarget(recordOf([...byRecord.keys()][0])!.typeGuid) : undefined, counts: { records: changed, fields: filled } })
  return filled
}

export function setRecordDetails(guid: string, details: { about?: SubjectRef | null; note?: string }): void {
  if (editRefused()) return
  const changed = change(new Set([guid]), (r) => {
    const next = { ...r }
    if (details.about === null) delete next.about
    else if (details.about) next.about = details.about
    if (details.note !== undefined) { if (details.note.trim()) next.note = details.note.trim(); else delete next.note }
    return JSON.stringify(next) === JSON.stringify(r) ? r : next
  })
  if (changed) recordEvent({ scope: 'record', action: 'properties', target: typeTarget(recordOf(guid)!.typeGuid), counts: { records: 1 } })
}

/** Adds the selected passage (or passages known by place) to a record's evidence. Returns how many were new to it. */
export function addEvidence(guid: string, from: { selection?: PendingSelection; passages?: EvidenceRef[] }): number {
  const record = recordOf(guid)
  const type = record && typeOf(record.typeGuid)
  if (!record || !type || editRefused()) return 0
  const codeGuid = ensureTypeCode(type)
  const marked = [...(from.selection ? markEvidence(from.selection, codeGuid) : []), ...(from.passages?.length ? markPassages(from.passages, codeGuid) : [])]
  const has = new Set(record.evidence.flatMap((e) => [e.selectionGuid, placeOf(e)?.selection?.guid ?? '']))
  const fresh = distinct(marked).filter((e) => !has.has(e.selectionGuid))
  if (fresh.length === 0) return 0
  change(new Set([guid]), (r) => ({ ...r, evidence: [...r.evidence, ...fresh], ...(r.about ? {} : { about: { kind: 'document' as const, sourceGuid: fresh[0].sourceGuid } }) }))
  recordEvent({ scope: 'record', action: 'evidence', target: typeTarget(type.guid), counts: { passages: fresh.length } })
  return fresh.length
}

export function removeEvidence(guid: string, selectionGuid: string): void {
  const record = recordOf(guid)
  const gone = record?.evidence.filter((e) => e.selectionGuid === selectionGuid) ?? []
  if (!record || gone.length === 0 || editRefused()) return
  change(new Set([guid]), (r) => ({ ...r, evidence: r.evidence.filter((e) => e.selectionGuid !== selectionGuid) }))
  const codes = codeOfType()
  unmarkUnused(gone.map((evidence) => ({ evidence, codeGuid: codes.get(record.typeGuid) ?? '' })), labiiaData().records, codes)
  recordEvent({ scope: 'record', action: 'evidence-off', target: typeTarget(record.typeGuid), counts: { passages: gone.length } })
}

/** The records and the marks of their evidence that no other record uses. */
export function deleteRecords(guids: readonly string[]): void {
  const set = new Set(guids)
  const gone = labiiaData().records.filter((r) => set.has(r.guid))
  if (gone.length === 0 || editRefused()) return
  const codes = codeOfType()
  editLabiia(({ records }) => ({ records: records.filter((r) => !set.has(r.guid)) }))
  unmarkUnused(gone.flatMap((r) => r.evidence.map((evidence) => ({ evidence, codeGuid: codes.get(r.typeGuid) ?? '' }))), labiiaData().records, codes)
  const types = new Set(gone.map((r) => r.typeGuid))
  recordEvent({ scope: 'record', action: 'delete', target: types.size === 1 ? typeTarget(gone[0].typeGuid) : undefined, counts: { records: gone.length } })
}

/** The fields in which records of one type say different things. A field only
 *  some of them fill in is no conflict: the merged record keeps what is there. */
export function conflictsOf(records: readonly ExtractionRecord[], fields: readonly FieldDef[]): { field: FieldDef; values: FieldValue[] }[] {
  return fields.flatMap((field) => {
    const said = [...new Map(records.map((r) => r.values[field.guid]).filter((v): v is FieldValue => !!v).map((v) => [JSON.stringify(v), v])).values()]
    if (field.cardinality === 'many' && said.every((v) => v.state === 'filled')) return []
    return said.length > 1 ? [{ field, values: said }] : []
  })
}

/** Records of one type become one: `into`, with the evidence of all of them.
 *  `chosen` says what the fields in conflict say from then on. */
export function mergeRecords(guids: readonly string[], into: string, chosen: Record<string, FieldValue> = {}): boolean {
  const target = recordOf(into)
  const type = target && typeOf(target.typeGuid)
  const others = labiiaData().records.filter((r) => r.guid !== into && guids.includes(r.guid) && r.typeGuid === target?.typeGuid)
  if (!target || !type || others.length === 0 || editRefused()) return false
  const all = [target, ...others]
  const values: Record<string, FieldValue> = {}
  for (const f of type.fields) {
    const said = all.map((r) => r.values[f.guid]).filter((v): v is FieldValue => !!v)
    if (chosen[f.guid]) values[f.guid] = chosen[f.guid]
    else if (f.cardinality === 'many' && said.length && said.every((v) => v.state === 'filled')) {
      values[f.guid] = { state: 'filled', values: [...new Set(said.flatMap((v) => (v.state === 'filled' ? v.values : [])))] }
    } else if (said.length) values[f.guid] = said[0]
  }
  const notes = [...new Set(all.map((r) => r.note?.trim()).filter((n): n is string => !!n))]
  const gone = new Set(others.map((r) => r.guid))
  editLabiia(({ records }) => ({
    records: records.filter((r) => !gone.has(r.guid)).map((r) => (r.guid !== into ? r : {
      ...r, values, evidence: distinct(all.flatMap((x) => x.evidence)), ...(r.about ? {} : pick(all)), ...(notes.length ? { note: notes.join('\n\n') } : {}), modifiedAt: new Date().toISOString()
    }))
  }))
  recordEvent({ scope: 'record', action: 'merge', target: typeTarget(type.guid), counts: { records: others.length } })
  return true
}

const pick = (records: ExtractionRecord[]): { about?: SubjectRef } => {
  const about = records.find((r) => r.about)?.about
  return about ? { about } : {}
}

/** The code that marks a type's evidence, for the reader's colours. */
export const typeCode = (type: RecordType): Code | undefined => useCodeStore.getState().findCode(type.codeGuid)

/** The records a passage supports. */
export function recordsWithEvidence(sourceGuid: string, selectionGuid: string): ExtractionRecord[] {
  const source = useDocumentStore.getState().sources.find((s) => s.guid === sourceGuid)
  if (!source) return []
  return labiiaData().records.filter((r) => r.evidence.some((e) => e.sourceGuid === sourceGuid && (e.selectionGuid === selectionGuid || placeOf(e, [source])?.selection?.guid === selectionGuid)))
}
