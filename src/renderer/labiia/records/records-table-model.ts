/**
 * The rows and columns of the table of records, apart from how it is drawn:
 * one row for each record of a type, one column for each of its fields, and
 * what the record says about where it comes from.
 *
 * A field nobody filled in is an empty cell; "not stated" and "does not
 * apply" are answers, written as such on screen and in every file.
 */
import type { Code, PlainTextSelection, QDASet, SurveyFormatData, TagCategory, TextSource } from '../../models/types'
import { t } from '../../i18n'
import { codepointSlice } from '../../utils/unicode'
import { membersOf, subjectKey, tagValue, valueKey } from '../attributes/subjects'
import type { EvidenceRef, ExtractionRecord, FieldDef, FieldValue, RecordType, SubjectRef } from '../state/model'
import type { CellValue, ColumnDef, ColumnKind } from '../tables/columns'
import { visibleColumns } from '../tables/grid-model'
import { parseTagDate } from '../units'
import { showValue, stateName } from './field-values'

export const FIELD_COLUMN = 'field:'
export const ATTRIBUTE_COLUMN = 'attr:'

export interface RecordTableContext {
  sources: readonly TextSource[]
  sourceContents: Readonly<Record<string, string>>
  /** The codes of the cases, which name them. */
  cases: readonly Code[]
  tags: readonly QDASet[]
  categories: readonly TagCategory[]
}

export interface EvidenceLine { evidence: EvidenceRef; documentName: string; text: string }

export interface RecordRow {
  key: string
  record: ExtractionRecord
  about: string
  document: string
  /** Each passage with its document and what it says now; read when asked. */
  passages: () => EvidenceLine[]
  /** Category guid → the values of whom the record is about. */
  attributes: Record<string, string>
}

const gone = (): string => t('reports.deletedDocument')

/** Names whom or what a record can be about. Indexed once. */
export function subjectNames(sources: readonly TextSource[], codes: readonly Code[]): (about: SubjectRef) => string {
  const documents = new Map(sources.map((s) => [s.guid, s]))
  const caseNames = new Map<string, string>()
  const walk = (list: readonly Code[]): void => { for (const c of list) { caseNames.set(c.guid, c.name); walk(c.children) } }
  walk(codes)
  const surveys = new Map<string, { respondents: Map<string, string>; questions: Map<string, string> }>()
  const survey = (source: TextSource): { respondents: Map<string, string>; questions: Map<string, string> } => {
    let found = surveys.get(source.guid)
    if (!found) {
      const data = (source.formatData as SurveyFormatData | undefined)?.survey
      found = {
        respondents: new Map((data?.respondents ?? []).map((r, i) => [r.id, r.displayName || t('results.respondentN', { n: i + 1 })])),
        questions: new Map((data?.questions ?? []).map((q) => [q.id, q.text]))
      }
      surveys.set(source.guid, found)
    }
    return found
  }
  return (about) => {
    if (about.kind === 'case') return caseNames.get(about.codeGuid) ?? ''
    const source = documents.get(about.sourceGuid)
    if (!source) return gone()
    if (about.kind === 'document') return source.name
    const names = survey(source)
    return (about.kind === 'respondent' ? names.respondents : names.questions).get(about.id) ?? about.id
  }
}

/** What each passage of evidence says now, or said when the passage is gone.
 *  A document is indexed the first time one of its passages is asked for. */
export function evidenceReader(sources: readonly TextSource[], sourceContents: Readonly<Record<string, string>>): (e: EvidenceRef) => EvidenceLine {
  const documents = new Map(sources.map((s) => [s.guid, s]))
  const selections = new Map<string, Map<string, PlainTextSelection>>()
  const points = new Map<string, string[]>()
  return (evidence) => {
    const source = documents.get(evidence.sourceGuid)
    if (!source) return { evidence, documentName: gone(), text: evidence.text ?? '' }
    let own = selections.get(source.guid)
    if (!own) selections.set(source.guid, (own = new Map(source.selections.map((s) => [s.guid, s]))))
    const selection = own.get(evidence.selectionGuid)
    let now = ''
    if (selection && !selection.pdfRegion && selection.endPosition > selection.startPosition) {
      const cell = selection.surveyCell
      if (cell) {
        const answer = (source.formatData as SurveyFormatData | undefined)?.survey?.respondents.find((r) => r.id === cell.respondentId)?.answers[cell.questionId]
        now = codepointSlice(Array.isArray(answer) ? answer.join('; ') : answer ?? '', selection.startPosition, selection.endPosition)
      } else {
        let text = points.get(source.guid)
        if (!text) points.set(source.guid, (text = [...(sourceContents[source.guid] ?? '')]))
        now = text.slice(selection.startPosition, selection.endPosition).join('')
      }
    }
    return { evidence, documentName: source.name, text: now || evidence.text || '' }
  }
}

/** The values of each subject that has a row, its own and those of what it
 *  belongs to (a respondent's or question's spreadsheet). */
function attributesOfSubjects(subjects: readonly SubjectRef[], tags: readonly QDASet[], categories: readonly TagCategory[]): Map<string, Record<string, string>> {
  const above = (ref: SubjectRef): SubjectRef[] =>
    ref.kind === 'respondent' || ref.kind === 'question' ? [ref, { kind: 'document', sourceGuid: ref.sourceGuid }] : [ref]
  const wanted = new Map<string, [string, string][]>()
  for (const ref of subjects) for (const r of above(ref)) wanted.set(subjectKey(r), [])
  const known = new Set(categories.map((c) => c.guid))
  for (const tag of tags) {
    const category = tag.categoryGuid
    const value = tagValue(tag)?.trim()
    if (!category || !known.has(category) || !value) continue
    for (const member of membersOf(tag)) wanted.get(subjectKey(member))?.push([category, value])
  }
  const out = new Map<string, Record<string, string>>()
  for (const ref of subjects) {
    const key = subjectKey(ref)
    if (out.has(key)) continue
    const values = new Map<string, Map<string, string>>()
    for (const part of above(ref)) {
      for (const [category, value] of wanted.get(subjectKey(part)) ?? []) {
        let own = values.get(category)
        if (!own) values.set(category, (own = new Map()))
        own.set(valueKey(value), value)
      }
    }
    out.set(key, Object.fromEntries([...values].map(([category, own]) => [category, [...own.values()].join('; ')])))
  }
  return out
}

/** One row for each record of the type, in the order they were made. */
export function recordRows(type: RecordType, records: readonly ExtractionRecord[], context: RecordTableContext): RecordRow[] {
  const own = records.filter((r) => r.typeGuid === type.guid)
  const name = subjectNames(context.sources, context.cases)
  const read = evidenceReader(context.sources, context.sourceContents)
  const documents = new Map(context.sources.map((s) => [s.guid, s.name]))
  const attributes = attributesOfSubjects(own.flatMap((r) => (r.about ? [r.about] : [])), context.tags, context.categories)
  return own.map((record): RecordRow => {
    const about = record.about
    const from = record.evidence.length ? record.evidence.map((e) => e.sourceGuid)
      : about && about.kind !== 'case' ? [about.sourceGuid] : []
    let lines: EvidenceLine[] | undefined
    return {
      key: record.guid,
      record,
      about: about ? name(about) : '',
      document: [...new Set(from)].map((g) => documents.get(g) ?? gone()).join('; '),
      passages: () => (lines ??= record.evidence.map(read)),
      attributes: about ? attributes.get(subjectKey(about)) ?? {} : {}
    }
  })
}

// ── Columns ───────────────────────────────────────────────────────────

const PLAIN_NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/

/** A value as files and ordering have it: numbers as numbers, dates as they
 *  are stored, and the two answers by name. */
export function storedCell(field: Pick<FieldDef, 'type'>, value: FieldValue | undefined): CellValue {
  if (!value) return null
  if (value.state !== 'filled') return stateName(value.state)
  if (field.type === 'numeric' && value.values.length === 1 && PLAIN_NUMBER.test(value.values[0])) return Number(value.values[0])
  return value.values.join('; ') || null
}

const kindOf = (type: FieldDef['type']): ColumnKind => (type === 'numeric' ? 'number' : type === 'date' ? 'date' : 'text')

/** The values a closed list's cell takes: its options and the two answers. */
export function cellOptions(field: Pick<FieldDef, 'listOptions'>): string[] {
  return [...(field.listOptions ?? []), stateName('missing'), stateName('notApplicable')]
}

export interface RecordColumnSettings {
  language: string
  readOnly: boolean
  /** The categories some row has a value of. */
  attributes: readonly TagCategory[]
}

export function usedAttributes(rows: readonly RecordRow[], categories: readonly TagCategory[]): TagCategory[] {
  const used = new Set<string>()
  for (const row of rows) for (const guid in row.attributes) used.add(guid)
  return categories.filter((c) => used.has(c.guid))
}

export function recordColumns(type: RecordType, { language, readOnly, attributes }: RecordColumnSettings): ColumnDef<RecordRow>[] {
  const info = (id: string, key: string, get: ColumnDef<RecordRow>['get'], more: Partial<ColumnDef<RecordRow>> = {}): ColumnDef<RecordRow> =>
    ({ id, header: () => t(`labiia.records.table.col.${key}`), get, kind: 'text', defaultVisible: true, ...more })
  return [
    info('about', 'about', (r) => r.about || null, { width: 180 }),
    info('document', 'document', (r) => r.document || null, { width: 160 }),
    ...type.fields.map((field): ColumnDef<RecordRow> => ({
      id: `${FIELD_COLUMN}${field.guid}`,
      header: () => field.name,
      // What the cell shows is what its editor opens with and reads back.
      get: (r) => showValue(field, r.record.values[field.guid], language) || null,
      sortValue: (r) => {
        const value = r.record.values[field.guid]
        return field.type === 'date' && value?.state === 'filled' ? value.values.map((v) => parseTagDate(v) ?? v).join('; ') : storedCell(field, value)
      },
      kind: kindOf(field.type),
      defaultVisible: true,
      width: field.type === 'longtext' ? 280 : field.type === 'text' ? 180 : 130,
      long: field.type === 'longtext',
      editable: !readOnly,
      ...(field.type === 'list' && field.cardinality === 'one' ? { options: () => cellOptions(field) } : {})
    })),
    info('evidenceCount', 'evidenceCount', (r) => r.record.evidence.length, { kind: 'number', width: 130 }),
    info('evidence', 'evidence', (r) => r.passages().map((p) => (p.text ? `${p.documentName}: ${p.text}` : p.documentName)).join('\n') || null,
      { long: true, width: 360, defaultVisible: false }),
    info('note', 'note', (r) => r.record.note ?? null, { long: true, width: 220 }),
    info('author', 'author', (r) => r.record.createdBy ?? null, { width: 120 }),
    info('createdAt', 'createdAt', (r) => localDay(r.record.createdAt), { kind: 'date', width: 100 }),
    ...attributes.map((a): ColumnDef<RecordRow> => ({
      id: `${ATTRIBUTE_COLUMN}${a.guid}`,
      header: () => a.name,
      get: (r) => {
        const raw = r.attributes[a.guid]
        if (raw === undefined) return null
        if (a.type === 'date') return parseTagDate(raw) ?? raw
        const n = a.type === 'numeric' ? Number(raw.replace(',', '.')) : NaN
        return Number.isFinite(n) ? n : raw
      },
      kind: kindOf(a.type === 'numeric' || a.type === 'date' ? a.type : 'text'),
      defaultVisible: false,
      width: 120
    }))
  ]
}

/** The day, where the person is, of a date and time as the file has it. */
function localDay(iso: string): string | null {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return iso.slice(0, 10) || null
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** The columns on screen, with the values of the fields as files have them. */
export function exportRecordColumns(type: RecordType, columns: ColumnDef<RecordRow>[], shownIds: string[]): ColumnDef<RecordRow>[] {
  const fields = new Map(type.fields.map((f) => [`${FIELD_COLUMN}${f.guid}`, f]))
  return visibleColumns(columns, shownIds).map((column) => {
    const field = fields.get(column.id)
    return field ? { ...column, get: column.sortValue! } : column
  })
}
