/**
 * The tools of AI apps over cases, records and attributes: listing them, and
 * proposing a value or a record for the person to approve in the AI
 * Assistance Viewer. As with every tool (tools.ts), what is answered and what
 * quotes are matched against is the project as it may be sent.
 */
import type { SurveyFormatData, TextSource } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { createValueIndex } from '../../labiia/attributes/attribute-grid-model'
import { subjectKey } from '../../labiia/attributes/subjects'
import type { AiMask } from '../../labiia/redaction/ai'
import type { ExtractionRecord, FieldDef, FieldValue, SubjectRef } from '../../labiia/state/model'
import { labiiaData } from '../../labiia/state/store'
import { systemCodes } from '../../labiia/system-codes'
import { buildCellText } from '../survey/cell-text'
import {
  attributeKind, fieldKind, findQuote, readAnswer, sameFieldValue, sameValues,
  type FillKind, type FillProblem, type FillQuote, type RecordFill, type SentPiece
} from './fill'
import { locateQuote, type ChatRefs, type ToolOutcome } from './tools'

type Input = Record<string, unknown>

const PER_CALL = { cases: 100, attributes: 200, records: 30 }
const MAX_VALUES = 20
const MAX_VALUE = 500
const MAX_FIELDS = 50
const MAX_QUOTE = 2000
const MAX_REASON = 1000
const SHOWN = 200

const fail = (content: string): ToolOutcome => ({ content, isError: true })
const norm = (r: unknown): string => String(r ?? '').trim().toUpperCase()

/** References for many things at once, looked up rather than searched. */
function referrer(map: Record<string, string>, prefix: string): (guid: string) => string {
  const back = new Map(Object.entries(map).map(([ref, guid]) => [guid, ref]))
  let n = Object.keys(map).length
  return (guid) => {
    let ref = back.get(guid)
    if (!ref) {
      ref = `${prefix}${++n}`
      map[ref] = guid
      back.set(guid, ref)
    }
    return ref
  }
}

const cases = () => systemCodes('cases', useCodeStore.getState().codes)
const surveyOf = (s: TextSource | undefined) =>
  s?.sourceType === 'survey' ? (s.formatData as SurveyFormatData | undefined)?.survey : undefined
const sourceBy = (guid: string | undefined) => useDocumentStore.getState().sources.find((s) => s.guid === guid)

function short(mask: AiMask, text: string): string {
  // Masked whole, then cut: a term cut in half would not be found.
  const flat = mask.free(text).replace(/\s+/g, ' ').trim()
  return flat.length > SHOWN ? `${flat.slice(0, SHOWN)}…` : flat
}

/** Whom a subject is, in references. */
function subjectRef(refs: ChatRefs, ref: SubjectRef): string {
  if (ref.kind === 'case') return referrer((refs.cases ??= {}), 'K')(ref.codeGuid)
  const d = referrer(refs.documents, 'D')(ref.sourceGuid)
  return ref.kind === 'document' ? d : `${d} ${ref.kind} ${ref.id}`
}

/** The subject the input names, or why it names none. */
function subjectFrom(input: Input, refs: ChatRefs): SubjectRef | string {
  if (input.case !== undefined) {
    const guid = refs.cases?.[norm(input.case)]
    return guid && cases().some((c) => c.guid === guid) ? { kind: 'case', codeGuid: guid } : `No case ${String(input.case)}: use list_cases.`
  }
  const source = sourceBy(refs.documents[norm(input.document)])
  if (!source) return `No document ${String(input.document ?? '')}: use list_documents for the references.`
  if (input.respondent === undefined) return { kind: 'document', sourceGuid: source.guid }
  const id = String(input.respondent)
  return surveyOf(source)?.respondents.some((r) => r.id === id)
    ? { kind: 'respondent', sourceGuid: source.guid, id }
    : 'No such respondent in this survey.'
}

// ── Reading ──────────────────────────────────────────────────────────

/** The attributes a subject of this kind can have. */
function offered(kind: SubjectRef['kind'] | undefined) {
  const meta = labiiaData().attributeMeta
  return useTagStore.getState().categories.filter((c) => {
    const about = meta[c.guid]
    return !kind || !about?.appliesTo?.length || about.appliesTo.includes(kind)
  })
}

function typeText(mask: AiMask, kind: FillKind): string {
  if (kind.boolean) return `yes or no (${mask.free(kind.boolean.yes)} | ${mask.free(kind.boolean.no)})`
  if (kind.type === 'list') return `one of: ${kind.options.map((o) => mask.free(o)).join(' | ')}`
  return kind.type === 'date' ? 'date (YYYY-MM-DD)' : kind.type === 'numeric' ? 'number (digits and a point)' : 'text'
}

function listCases(input: Input, refs: ChatRefs, mask: AiMask): ToolOutcome {
  const all = cases()
  if (!all.length) return { content: 'The project has no cases.' }
  const from = Math.max(0, Math.floor(Number(input.from) || 0))
  const data = labiiaData()
  const index = createValueIndex()(useTagStore.getState().tags)
  const attributes = offered('case')
  const shown = all.slice(from, from + PER_CALL.cases)
  const wanted = new Set(shown.map((c) => c.guid))
  const passages = new Map<string, number>()
  for (const s of useDocumentStore.getState().sources) {
    for (const sel of s.selections) for (const c of sel.codings) if (wanted.has(c.codeGuid)) passages.set(c.codeGuid, (passages.get(c.codeGuid) ?? 0) + 1)
  }
  const ref = referrer((refs.cases ??= {}), 'K')
  const lines = shown.map((c) => {
    const key = subjectKey({ kind: 'case', codeGuid: c.guid })
    const values = attributes.flatMap((a) => {
      const own = index.get(a.guid)?.values.get(key)
      return own?.length ? [`${mask.free(a.name)}=${short(mask, own.join('; '))}`] : []
    })
    return `${ref(c.guid)} | ${mask.free(c.name)} | ${data.cases[c.guid]?.role ?? 'participant'} | ${passages.get(c.guid) ?? 0} passages${values.length ? ` | ${values.join(', ')}` : ''}`
  })
  const more = from + shown.length < all.length ? `\n[${from + shown.length} of ${all.length}; read on with from=${from + shown.length}.]` : ''
  return { content: lines.join('\n') + more }
}

function listAttributes(input: Input, refs: ChatRefs, mask: AiMask): ToolOutcome {
  let subject: SubjectRef | undefined
  if (input.case !== undefined || input.document !== undefined) {
    const found = subjectFrom(input, refs)
    if (typeof found === 'string') return fail(found)
    subject = found
  }
  const all = offered(subject?.kind)
  if (!all.length) return { content: 'The project has no attributes.' }
  const from = Math.max(0, Math.floor(Number(input.from) || 0))
  const meta = labiiaData().attributeMeta
  const index = subject ? createValueIndex()(useTagStore.getState().tags) : undefined
  const ref = referrer((refs.attributes ??= {}), 'A')
  const shown = all.slice(from, from + PER_CALL.attributes)
  const lines = shown.map((a) => {
    const about = meta[a.guid]
    const kind = attributeKind(a, about)
    const parts = [`${ref(a.guid)} | ${mask.free(a.name)} | ${typeText(mask, kind)} | ${kind.many ? 'several values' : 'one value'}`]
    if (about?.description?.trim()) parts.push(`how to fill: ${short(mask, about.description)}`)
    if (subject) {
      const key = subjectKey(subject)
      const own = index!.get(a.guid)?.values.get(key)
      const absent = about?.absent?.[key]
      parts.push(`now: ${own?.length ? short(mask, own.join('; ')) : absent === 'missing' ? 'not stated' : absent ? 'not applicable' : 'empty'}`)
    }
    return parts.join(' | ')
  })
  const more = from + shown.length < all.length ? `\n[${from + shown.length} of ${all.length}; read on with from=${from + shown.length}.]` : ''
  return { content: lines.join('\n') + more }
}

const said = (mask: AiMask, v: FieldValue): string =>
  v.state === 'filled' ? short(mask, v.values.join('; ')) : v.state === 'missing' ? 'not stated' : 'not applicable'

function listRecords(input: Input, refs: ChatRefs, mask: AiMask): ToolOutcome {
  const { recordTypes, records } = labiiaData()
  if (!recordTypes.length) return { content: 'The project has no record types.' }
  const typeRef = referrer((refs.recordTypes ??= {}), 'T')
  const fieldRef = referrer((refs.fields ??= {}), 'F')
  const recordRef = referrer((refs.records ??= {}), 'R')
  let types = recordTypes
  if (input.type !== undefined) {
    types = recordTypes.filter((t) => t.guid === refs.recordTypes![norm(input.type)])
    if (!types.length) return fail(`No record type ${String(input.type)}: use list_records without a type.`)
  }
  const out: string[] = []
  for (const t of types) {
    out.push(`${typeRef(t.guid)} | ${mask.free(t.name)}${t.description ? ` — ${short(mask, t.description)}` : ''}`)
    for (const f of t.fields) {
      const kind = fieldKind(f)
      out.push(`  ${fieldRef(f.guid)} | ${mask.free(f.name)} | ${typeText(mask, kind)}${kind.many ? ' | several values' : ''}${f.description ? ` | how to fill: ${short(mask, f.description)}` : ''}`)
    }
  }
  // Records are listed for one type at a time.
  if (types.length === 1) {
    const own = records.filter((r) => r.typeGuid === types[0].guid)
    const from = Math.max(0, Math.floor(Number(input.from) || 0))
    const shown = own.slice(from, from + PER_CALL.records)
    out.push(own.length ? 'Records:' : 'No records of this type yet.')
    for (const r of shown) {
      const values = types[0].fields.flatMap((f) => (r.values[f.guid] ? [`${fieldRef(f.guid)}=${said(mask, r.values[f.guid])}`] : []))
      out.push(`${recordRef(r.guid)} | about ${r.about ? subjectRef(refs, r.about) : '—'} | ${values.join('; ')}`)
    }
    if (from + shown.length < own.length) out.push(`[${from + shown.length} of ${own.length}; read on with from=${from + shown.length}.]`)
  } else out.push('[Give a type to read its records.]')
  return { content: out.join('\n') }
}

// ── Proposing ────────────────────────────────────────────────────────

/** A document's text, or the answers of a survey (all, or one respondent's), as sent. */
function piecesOf(source: TextSource, mask: AiMask, respondent?: string): SentPiece[] {
  const sv = surveyOf(source)
  if (!sv) {
    const original = useDocumentStore.getState().sourceContents[source.guid] ?? ''
    return [{ sourceGuid: source.guid, start: 0, original, sent: mask.text({ sourceGuid: source.guid }, original) }]
  }
  const rows = respondent === undefined ? sv.respondents : sv.respondents.filter((r) => r.id === respondent)
  return rows.flatMap((r) => sv.questions.flatMap((q) => {
    const original = buildCellText(r.answers[q.id])
    if (!original.trim()) return []
    const surveyCell = { respondentId: r.id, questionId: q.id }
    return [{ sourceGuid: source.guid, surveyCell, start: 0, original, sent: mask.text({ sourceGuid: source.guid, cell: surveyCell }, original) }]
  }))
}

/** The quote's place, nothing for no quote, or why it can't be used. */
function quoteOf(item: Input, subject: SubjectRef | undefined, refs: ChatRefs, mask: AiMask): FillQuote | string | undefined {
  const quote = String(item.quote ?? '').trim().slice(0, MAX_QUOTE)
  if (!quote) return undefined
  let source: TextSource | undefined
  if (item.quote_document !== undefined) source = sourceBy(refs.documents[norm(item.quote_document)])
  else if (subject && subject.kind !== 'case') source = sourceBy(subject.sourceGuid)
  if (!source) return 'Say which document the quote is from (quote_document).'
  if (mask.excluded(source.guid)) return 'That document is not shared: it has a sensitive mark on a page or recording.'
  if (!/[\p{L}\p{N}]/u.test(quote)) return 'Quote some visible text: hidden characters alone don\'t say which passage you mean.'
  const respondent = subject?.kind === 'respondent' && subject.sourceGuid === source.guid ? subject.id : undefined
  return findQuote(piecesOf(source, mask, respondent), quote, locateQuote)
    ?? 'That quote isn\'t in the document. Copy it exactly from what you read (read_document or search_text).'
}

/** The values an input gives, read against what is accepted. */
function answerOf(item: Input, kind: FillKind): { values: string[]; notStated: boolean; problem?: FillProblem } | string {
  if (item.not_stated === true) return { values: [], notStated: true }
  const raw = Array.isArray(item.values) ? item.values : item.value !== undefined ? [item.value] : []
  if (!raw.length || raw.length > MAX_VALUES || raw.some((v) => typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean')) {
    return `Give "values" (1 to ${MAX_VALUES} texts) or "not_stated": true.`
  }
  const read = readAnswer(kind, raw.map((v) => String(v).slice(0, MAX_VALUE)))
  if (!read.values.length) return 'Give a value, or "not_stated": true.'
  if (read.problem === 'hidden') return 'A value holds hidden characters (█): that would write over text you can\'t see.'
  if (read.problem === 'date') return 'Write dates as YYYY-MM-DD (or YYYY-MM, or YYYY).'
  if (read.problem === 'number') return 'Write numbers with digits and, for decimals, a point (no thousands separator).'
  return { values: read.values, notStated: false, ...(read.problem ? { problem: read.problem } : {}) }
}

const PROPOSED = 'Proposed; the user will review it.'
const NOT_LISTED = ' Marked as a problem: a value is not one of the options.'
const reasonOf = (input: Input): string => String(input.reason ?? '').slice(0, MAX_REASON)

function proposeAttributeValue(input: Input, refs: ChatRefs, mask: AiMask): ToolOutcome {
  const guid = refs.attributes?.[norm(input.attribute)]
  const category = useTagStore.getState().categories.find((c) => c.guid === guid)
  if (!category) return fail(`No attribute ${String(input.attribute)}: use list_attributes.`)
  const subject = subjectFrom(input, refs)
  if (typeof subject === 'string') return fail(subject)
  if (!offered(subject.kind).includes(category)) return fail('That attribute isn\'t used for this kind of subject.')
  const about = labiiaData().attributeMeta[category.guid]
  const answer = answerOf(input, attributeKind(category, about))
  if (typeof answer === 'string') return fail(answer)
  const quote = quoteOf(input, subject, refs, mask)
  if (typeof quote === 'string') return fail(quote)
  const key = subjectKey(subject)
  const before = createValueIndex()(useTagStore.getState().tags).get(category.guid)?.values.get(key) ?? []
  if (answer.notStated && before.length) return fail('It already has a value, which is never removed this way.')
  if (answer.notStated ? about?.absent?.[key] === 'missing' : sameValues(before, answer.values)) return fail('It already has that value.')
  return {
    content: PROPOSED + (answer.problem === 'option' ? NOT_LISTED : ''),
    proposals: [{
      change: {
        type: 'setAttribute', subject, categoryGuid: category.guid, values: answer.values, before,
        ...(answer.notStated ? { notStated: true as const } : {}), ...(answer.problem ? { problem: answer.problem } : {}), ...(quote ? { quote } : {})
      },
      reason: reasonOf(input)
    }]
  }
}

function proposeRecord(input: Input, refs: ChatRefs, mask: AiMask): ToolOutcome {
  const { recordTypes, records } = labiiaData()
  const type = recordTypes.find((t) => t.guid === refs.recordTypes?.[norm(input.type)])
  if (!type) return fail(`No record type ${String(input.type)}: use list_records.`)
  let record: ExtractionRecord | undefined
  if (input.record !== undefined) {
    record = records.find((r) => r.guid === refs.records?.[norm(input.record)] && r.typeGuid === type.guid)
    if (!record) return fail(`No record ${String(input.record)} of that type: use list_records.`)
  }
  let about = record?.about
  if (!record) {
    const found = subjectFrom(input, refs)
    if (typeof found === 'string') return fail(found)
    about = found
  }
  const items = Array.isArray(input.fields) ? input.fields.filter((f): f is Input => !!f && typeof f === 'object') : []
  if (!items.length || items.length > MAX_FIELDS) return fail(`Give 1 to ${MAX_FIELDS} fields.`)
  const byGuid = new Map<string, FieldDef>(type.fields.map((f) => [f.guid, f]))
  const fills: RecordFill[] = []
  const taken = new Set<string>()
  let flagged = false
  for (const item of items) {
    const field = byGuid.get(refs.fields?.[norm(item.field)] ?? '')
    if (!field || taken.has(field.guid)) return fail(`No field ${String(item.field)} in that type (or given twice).`)
    taken.add(field.guid)
    const answer = answerOf(item, fieldKind(field))
    if (typeof answer === 'string') return fail(`${String(item.field)}: ${answer}`)
    const quote = quoteOf(item, about, refs, mask)
    if (typeof quote === 'string') return fail(`${String(item.field)}: ${quote}`)
    const value: FieldValue = answer.notStated ? { state: 'missing' } : { state: 'filled', values: answer.values }
    const before = record?.values[field.guid]
    if (sameFieldValue(before, value) || (answer.notStated && before?.state === 'filled')) continue
    flagged ||= !!answer.problem
    fills.push({ fieldGuid: field.guid, value, ...(before ? { before } : {}), ...(answer.problem ? { problem: answer.problem } : {}), ...(quote ? { quote } : {}) })
  }
  if (!fills.length) return fail('The record already says that.')
  return {
    content: PROPOSED + (flagged ? NOT_LISTED : ''),
    proposals: [{
      change: { type: 'fillRecord', typeGuid: type.guid, ...(about ? { about } : {}), ...(record ? { recordGuid: record.guid } : {}), fields: fills },
      reason: reasonOf(input)
    }]
  }
}

export const FILL_TOOLS: Record<string, (input: Input, refs: ChatRefs, mask: AiMask) => ToolOutcome> = {
  list_cases: listCases,
  list_attributes: listAttributes,
  list_records: listRecords,
  propose_attribute_value: proposeAttributeValue,
  propose_record: proposeRecord
}
