/**
 * The names of whom a record can be about: documents, cases and the rows of a
 * spreadsheet or survey. Looked up, never searched: there may be thousands of
 * records and tens of thousands of rows.
 */
import type { Code, SurveyFormatData, TextSource } from '../../models/types'
import type { SubjectRef } from '../state/model'

export type SubjectKind = 'document' | 'case' | 'respondent'

export interface SubjectOption {
  ref: SubjectRef
  name: string
  /** The spreadsheet a row belongs to. */
  detail?: string
}

const rowsOf = (s: TextSource): { id: string; displayName: string }[] => (s.formatData as SurveyFormatData | undefined)?.survey?.respondents ?? []

/** Names by reference. Undefined for a subject that is gone. */
export function createSubjectNames(sources: readonly TextSource[], cases: readonly Code[]): (ref: SubjectRef) => string | undefined {
  let documents: Map<string, TextSource> | undefined
  let caseNames: Map<string, string> | undefined
  const rows = new Map<string, Map<string, string>>()
  const document = (guid: string): TextSource | undefined => (documents ??= new Map(sources.map((s) => [s.guid, s]))).get(guid)
  return (ref) => {
    if (ref.kind === 'case') return (caseNames ??= new Map(cases.map((c) => [c.guid, c.name]))).get(ref.codeGuid)
    const source = document(ref.sourceGuid)
    if (!source || ref.kind === 'document') return source?.name
    if (ref.kind === 'question') return source.name
    let own = rows.get(source.guid)
    if (!own) rows.set(source.guid, (own = new Map(rowsOf(source).map((r) => [r.id, r.displayName]))))
    const name = own.get(ref.id)
    return name === undefined ? undefined : `${name} · ${source.name}`
  }
}

/** Everything of one kind a record can be said to be about. */
export function subjectOptions(sources: readonly TextSource[], cases: readonly Code[], kind: SubjectKind): SubjectOption[] {
  if (kind === 'case') return cases.map((c) => ({ ref: { kind: 'case', codeGuid: c.guid }, name: c.name }))
  if (kind === 'document') {
    // A spreadsheet's rows are subjects of their own.
    return sources.filter((s) => s.sourceType !== 'survey').map((s) => ({ ref: { kind: 'document', sourceGuid: s.guid }, name: s.name }))
  }
  return sources.filter((s) => s.sourceType === 'survey').flatMap((s) =>
    rowsOf(s).map((r): SubjectOption => ({ ref: { kind: 'respondent', sourceGuid: s.guid, id: r.id }, name: r.displayName, detail: s.name })))
}
