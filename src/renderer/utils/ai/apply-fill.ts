/**
 * Making the approved values of attributes and records, and telling whether
 * an approved one is still in the project (for Undo).
 *
 * A value is only written over what the proposal showed as there before: if
 * the person changed it meanwhile, the proposal fails and nothing is touched.
 * The values of a batch are written in one change, so one Undo takes them.
 */
import i18n from 'i18next'
import type { AiProposal } from '../../stores/ai-store'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { writeValues, type CellEdit } from '../../labiia/attributes/attribute-grid-actions'
import { createValueIndex } from '../../labiia/attributes/attribute-grid-model'
import { subjectKey } from '../../labiia/attributes/subjects'
import { addEvidence, createRecord, recordOf, setFieldValues, typeOf } from '../../labiia/records/edit'
import { createSubjectNames } from '../../labiia/records/subject-names'
import { editLabiia } from '../../labiia/state/edit'
import { labiiaData } from '../../labiia/state/store'
import type { EvidenceRef, FieldValue, RecordType, SubjectRef } from '../../labiia/state/model'
import { systemCodes } from '../../labiia/system-codes'
import { codepointSlice } from '../unicode'
import { buildCellText } from '../survey/cell-text'
import type { SurveyFormatData } from '../../models/types'
import { useAnalysisTabsStore } from '../../stores/analysis-tabs-store'
import { useProjectStore } from '../../stores/project-store'
import { CANNOT_APPLY, sameFieldValue, sameValues, type DraftSummaryChange, type FillChange, type FillQuote, type FillRecordChange, type RecordFill, type SetAttributeChange } from './fill'

const fillText = (key: string, vars?: Record<string, unknown>) => i18n.t(`labiia.ai.fill.${key}`, vars) as string

export type FillResult = { status: 'approved'; made?: string } | { status: 'failed'; failure: string }
const failed = (why: string): FillResult => ({ status: 'failed', failure: fillText(`fail.${why}`) })

const survey = (guid: string) =>
  (useDocumentStore.getState().sources.find((s) => s.guid === guid)?.formatData as SurveyFormatData | undefined)?.survey

export function subjectExists(ref: SubjectRef): boolean {
  if (ref.kind === 'case') return systemCodes('cases', useCodeStore.getState().codes).some((c) => c.guid === ref.codeGuid)
  if (ref.kind === 'respondent') return !!survey(ref.sourceGuid)?.respondents.some((r) => r.id === ref.id)
  return useDocumentStore.getState().sources.some((s) => s.guid === ref.sourceGuid)
}

export function subjectName(ref: SubjectRef): string {
  const name = createSubjectNames(useDocumentStore.getState().sources, systemCodes('cases', useCodeStore.getState().codes))(ref)
  return name ?? ''
}

/** Whether the quoted words are still at that place. */
function quoteHolds(q: FillQuote): boolean {
  let text = useDocumentStore.getState().sourceContents[q.sourceGuid] ?? ''
  if (q.surveyCell) {
    const r = survey(q.sourceGuid)?.respondents.find((x) => x.id === q.surveyCell!.respondentId)
    text = r ? buildCellText(r.answers[q.surveyCell.questionId]) : ''
  }
  return codepointSlice(text, q.start, q.end) === q.text
}

/** What the project says now, read once for a whole batch. */
function attributeState(): (categoryGuid: string, ref: SubjectRef) => { values: string[]; absent?: string } {
  const index = createValueIndex()(useTagStore.getState().tags)
  const meta = labiiaData().attributeMeta
  return (categoryGuid, ref) => {
    const key = subjectKey(ref)
    return { values: index.get(categoryGuid)?.values.get(key) ?? [], absent: meta[categoryGuid]?.absent?.[key] }
  }
}

function applyAttributes(proposals: readonly AiProposal[], results: Map<string, FillResult>): void {
  if (!proposals.length) return
  const read = attributeState()
  const known = new Set(useTagStore.getState().categories.map((c) => c.guid))
  const exists = new Map<string, boolean>()
  const written = new Map<string, string[]>()
  const edits: CellEdit[] = []
  for (const p of proposals) {
    const c = p.change as SetAttributeChange
    const who = subjectKey(c.subject)
    if (!exists.has(who)) exists.set(who, subjectExists(c.subject))
    if (!known.has(c.categoryGuid)) { results.set(p.id, failed('noAttribute')); continue }
    if (!exists.get(who)) { results.set(p.id, failed('noSubject')); continue }
    if (c.problem && CANNOT_APPLY.has(c.problem)) { results.set(p.id, failed(c.problem)); continue }
    const key = `${c.categoryGuid}\u0000${who}`
    const now = read(c.categoryGuid, c.subject)
    const values = written.get(key) ?? now.values
    if (c.notStated ? !values.length && now.absent === 'missing' : sameValues(values, c.values)) {
      results.set(p.id, { status: 'approved' })
      continue
    }
    // A value is never removed because a text does not say it.
    if (!sameValues(values, c.before) || (c.notStated && values.length)) { results.set(p.id, failed('changed')); continue }
    edits.push({
      ref: c.subject, categoryGuid: c.categoryGuid,
      change: c.notStated ? { kind: 'absent', state: 'missing' } : { kind: 'set', values: c.values, newOptions: [] }
    })
    written.set(key, c.values)
    results.set(p.id, { status: 'approved' })
  }
  if (edits.length) writeValues(edits)
}

/** The fields of a proposal that can be written in the type as it is now. */
function usable(c: FillRecordChange, type: RecordType): RecordFill[] {
  const fields = new Set(type.fields.map((f) => f.guid))
  return c.fields.filter((f) => fields.has(f.fieldGuid) && !(f.problem && CANNOT_APPLY.has(f.problem)))
}

/** Options the person accepts by approving join the field's list. */
function addOptions(type: RecordType, fills: readonly RecordFill[]): void {
  const added = new Map<string, string[]>()
  for (const f of fills) if (f.problem === 'option' && f.value.state === 'filled') added.set(f.fieldGuid, f.value.values)
  if (!added.size) return
  editLabiia(({ recordTypes }) => ({
    recordTypes: recordTypes.map((r) => (r.guid !== type.guid ? r : {
      ...r,
      fields: r.fields.map((field) => (added.has(field.guid)
        ? { ...field, listOptions: [...new Set([...(field.listOptions ?? []), ...added.get(field.guid)!])] }
        : field))
    }))
  }))
}

function applyRecord(c: FillRecordChange): FillResult {
  const type = typeOf(c.typeGuid)
  if (!type) return failed('noType')
  const record = c.recordGuid ? recordOf(c.recordGuid) : undefined
  if (c.recordGuid && !record) return failed('noRecord')
  if (c.about && !subjectExists(c.about)) return failed('noSubject')
  const fills = usable(c, type)
  if (!fills.length) return failed('nothing')
  if (record && fills.some((f) => !sameFieldValue(record.values[f.fieldGuid], f.value) && !sameFieldValue(record.values[f.fieldGuid], f.before))) {
    return failed('changed')
  }
  const quotes = fills.flatMap((f) => (f.quote ? [f.quote] : []))
  if (!quotes.every(quoteHolds)) return failed('textChanged')
  const passages: EvidenceRef[] = quotes.map((q) => ({
    sourceGuid: q.sourceGuid, selectionGuid: '', start: q.start, end: q.end, text: q.text, ...(q.surveyCell ? { surveyCell: q.surveyCell } : {})
  }))
  addOptions(type, fills)
  if (record) {
    setFieldValues(fills.map((f) => ({ recordGuid: record.guid, fieldGuid: f.fieldGuid, value: f.value })))
    if (passages.length) addEvidence(record.guid, { passages })
    return { status: 'approved', made: record.guid }
  }
  const values: Record<string, FieldValue> = Object.fromEntries(fills.map((f) => [f.fieldGuid, f.value]))
  const made = createRecord({ typeGuid: type.guid, ...(c.about ? { about: c.about } : {}), values, passages, origin: 'ai' })
  return made ? { status: 'approved', made } : failed('noType')
}

/** The name of a matrix, saved or still only in its tab; undefined when it is gone. */
export function matrixName(guid: string): string | undefined {
  const saved = useProjectStore.getState().savedAnalyses?.find((a) => a.guid === guid)
  if (saved) return saved.name
  return Object.values(useAnalysisTabsStore.getState().instances).find((x) => (x.config as { draftGuid?: string } | undefined)?.draftGuid === guid)?.title
}

/** A draft that is approved stays beside its cell: only the matrix writes in it. */
function applyDraft(c: DraftSummaryChange): FillResult {
  if (c.problem && CANNOT_APPLY.has(c.problem)) return failed(c.problem)
  return matrixName(c.matrixGuid) === undefined ? failed('noMatrix') : { status: 'approved' }
}

/** Makes the approved values and records among `proposals`. */
export function applyFills(proposals: readonly AiProposal[]): Map<string, FillResult> {
  const results = new Map<string, FillResult>()
  applyAttributes(proposals.filter((p) => p.change.type === 'setAttribute'), results)
  for (const p of proposals) {
    if (p.change.type === 'fillRecord') results.set(p.id, applyRecord(p.change))
    else if (p.change.type === 'draftSummary') results.set(p.id, applyDraft(p.change))
  }
  return results
}

/** Whether each approved value or record is in the project as it now is. */
export function fillInProject(): (change: FillChange) => boolean {
  let read: ReturnType<typeof attributeState> | undefined
  let records: Map<string, Record<string, FieldValue>> | undefined
  return (c) => {
    // Undo has nothing of a draft to take back.
    if (c.type === 'draftSummary') return true
    if (c.type === 'setAttribute') {
      const now = (read ??= attributeState())(c.categoryGuid, c.subject)
      return c.notStated ? !now.values.length && now.absent === 'missing' : sameValues(now.values, c.values)
    }
    records ??= new Map(labiiaData().records.map((r) => [r.guid, r.values]))
    const values = records.get(c.recordGuid ?? c.made ?? '')
    const type = typeOf(c.typeGuid)
    return !!values && !!type && usable(c, type).every((f) => sameFieldValue(values[f.fieldGuid], f.value))
  }
}

/** A line for the Logbook about one approved value or record. */
export function describeFill(c: FillChange): string {
  if (c.type === 'draftSummary') {
    return fillText('log.draft', { row: c.row, code: useCodeStore.getState().findCode(c.codeGuid)?.name ?? '' })
  }
  if (c.type === 'setAttribute') {
    const attribute = useTagStore.getState().categories.find((x) => x.guid === c.categoryGuid)?.name ?? ''
    return fillText('log.attribute', { attribute, subject: subjectName(c.subject), value: c.notStated ? fillText('notStated') : c.values.join('; ') })
  }
  return fillText('log.record', { type: typeOf(c.typeGuid)?.name ?? '', subject: c.about ? subjectName(c.about) : '' })
}
