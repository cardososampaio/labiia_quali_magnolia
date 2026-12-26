/**
 * The values an AI proposes for attributes and records: what a proposal
 * carries and whether an answer is a value the program can keep. The same
 * rules serve "Fill with AI" and the AI apps' connector.
 *
 * A proposal with a problem is never applied together with the others: the
 * person decides it on its own. A value that can't be stored (not a date, not
 * a number, holding blocked characters) can't be approved at all.
 */
import { valueKey } from '../../labiia/attributes/subjects'
import type { TagCategory } from '../../models/types'
import type { AttributeMeta, FieldDef, FieldValue, SubjectRef } from '../../labiia/state/model'
import { asBoolean, parseDate } from '../../labiia/tabular-import/values'
import { parseTagDate } from '../../labiia/units'
import type { AnalysisLanguage } from '../../labiia/ai/analysis-language'

export type FillProblem =
  /** Not one of the options of a closed list. Approving adds it to the list. */
  | 'option'
  | 'date'
  | 'number'
  /** No quote, or words that are not in the text. */
  | 'quote'
  /** Parts of a long document answered differently. */
  | 'conflict'
  /** Holds characters that were blocked before sending. */
  | 'hidden'

/** Problems of a value the program can't store. */
export const CANNOT_APPLY: ReadonlySet<FillProblem> = new Set(['date', 'number', 'hidden'])

/** Words of a document, by place, shown as what an answer rests on. */
export interface FillQuote {
  sourceGuid: string
  start: number
  end: number
  surveyCell?: { respondentId: string; questionId: string }
  text: string
  /** The coded passage they were read in. */
  selectionGuid?: string
}

export interface SetAttributeChange {
  type: 'setAttribute'
  subject: SubjectRef
  categoryGuid: string
  values: string[]
  /** The text does not say: the subject is marked "not stated". */
  notStated?: true
  /** What the subject had when this was proposed: shown, and still there when approved. */
  before: string[]
  problem?: FillProblem
  quote?: FillQuote
  /** The quote that is not in the text. */
  unfound?: string
  language?: AnalysisLanguage
}

export interface RecordFill {
  fieldGuid: string
  value: FieldValue
  /** What an existing record said when this was proposed. */
  before?: FieldValue
  problem?: FillProblem
  quote?: FillQuote
  unfound?: string
}

export interface FillRecordChange {
  type: 'fillRecord'
  typeGuid: string
  about?: SubjectRef
  /** The record to fill in; none makes a new one. */
  recordGuid?: string
  fields: RecordFill[]
  /** The record approving made (kept so that Undo and Redo can find it). */
  made?: string
  language?: AnalysisLanguage
}

/** A text proposed for a cell of a Framework Matrix. Approving it writes
 *  nothing: it waits beside the cell, and the person uses it there. */
export interface DraftSummaryChange {
  type: 'draftSummary'
  matrixGuid: string
  /** summaryKey of the row and the code. */
  cell: string
  /** The row as it read when this was asked for. */
  row: string
  codeGuid: string
  text: string
  /** The AI says the passages are too little to go by. */
  insufficient?: true
  quotes: FillQuote[]
  /** Quotes that are not in the passages. */
  unfound?: string[]
  problem?: FillProblem
  language: AnalysisLanguage
  /** Already taken to the cell. */
  used?: true
}

export type FillChange = SetAttributeChange | FillRecordChange | DraftSummaryChange

export const isFillChange = (c: { type: string }): c is FillChange =>
  c.type === 'setAttribute' || c.type === 'fillRecord' || c.type === 'draftSummary'

/** What one attribute or field accepts. */
export interface FillKind {
  type: 'text' | 'longtext' | 'date' | 'numeric' | 'list'
  options: readonly string[]
  many: boolean
  /** A list of yes and no: the two values as stored. */
  boolean?: { yes: string; no: string }
}

export function attributeKind(category: TagCategory, about?: AttributeMeta): FillKind {
  const options = category.type === 'list' ? category.listOptions ?? [] : []
  const yes = about?.display === 'boolean' && options.length >= 2 ? about.trueOption ?? options[0] : undefined
  const no = yes === undefined ? undefined : options.find((o) => valueKey(o) !== valueKey(yes))
  return {
    type: category.type, options, many: about?.cardinality !== 'one' && no === undefined,
    ...(yes !== undefined && no !== undefined ? { boolean: { yes, no } } : {})
  }
}

export const fieldKind = (field: FieldDef): FillKind =>
  ({ type: field.type, options: field.type === 'list' ? field.listOptions ?? [] : [], many: field.cardinality === 'many' })

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/
const PARTIAL_DATE = /^\d{4}(-\d{2})?$/

export const sameValues = (a: readonly string[], b: readonly string[]): boolean => {
  if (a.length !== b.length) return false
  const keys = new Set(b.map(valueKey))
  return a.every((v) => keys.has(valueKey(v)))
}

export function sameFieldValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (!a || !b) return a === b
  if (a.state !== b.state) return false
  return a.state !== 'filled' || (b.state === 'filled' && sameValues(a.values, b.values))
}

/** One value as it is stored, or why it can't be. */
function readOne(kind: FillKind, text: string): { value: string; problem?: FillProblem } {
  // Blocked characters come from what was hidden: writing them would damage the project.
  if (text.includes('█')) return { value: text, problem: 'hidden' }
  const option = kind.options.find((o) => valueKey(o) === valueKey(text))
  if (kind.boolean) {
    if (option !== undefined) return { value: option }
    const is = asBoolean(text)
    return is === undefined ? { value: text, problem: 'option' } : { value: is ? kind.boolean.yes : kind.boolean.no }
  }
  if (kind.type === 'list') return option !== undefined ? { value: option } : { value: text, problem: 'option' }
  if (kind.type === 'date') {
    const iso = parseDate(text, 'ymd') ?? (PARTIAL_DATE.test(text) ? parseTagDate(text) : undefined)
    return iso === undefined ? { value: text, problem: 'date' } : { value: iso }
  }
  // Only the plain form that was asked for: "1,234" reads two ways.
  if (kind.type === 'numeric') return PLAIN_NUMBER.test(text) ? { value: text } : { value: text, problem: 'number' }
  return { value: text }
}

/** An answer's values as they would be stored. */
export function readAnswer(kind: FillKind, raw: readonly string[]): { values: string[]; problem?: FillProblem } {
  const values: string[] = []
  const seen = new Set<string>()
  let problem: FillProblem | undefined
  const worse = (p: FillProblem | undefined): void => {
    if (p && (!problem || (CANNOT_APPLY.has(p) && !CANNOT_APPLY.has(problem)))) problem = p
  }
  for (const r of raw) {
    const text = r.trim()
    if (!text) continue
    const read = readOne(kind, text)
    worse(read.problem)
    if (seen.has(valueKey(read.value))) continue
    seen.add(valueKey(read.value))
    values.push(read.value)
  }
  if (!kind.many && values.length > 1) {
    worse('conflict')
    values.length = 1
  }
  return { values, ...(problem ? { problem } : {}) }
}

/** The problems a proposal carries (none for other kinds of change). */
export function problemsOf(change: { type: string }): FillProblem[] {
  const c = change as FillChange
  if (c.type === 'setAttribute' || c.type === 'draftSummary') return c.problem ? [c.problem] : []
  if (c.type === 'fillRecord') return [...new Set(c.fields.flatMap((f) => (f.problem ? [f.problem] : [])))]
  return []
}

/** Where an answer's quote is, in the pieces of text that were sent. */
export interface SentPiece {
  sourceGuid: string
  surveyCell?: { respondentId: string; questionId: string }
  /** Where the piece starts in its document or answer, in code points. */
  start: number
  original: string
  /** As sent: the same positions, what is sensitive blocked. */
  sent: string
  selectionGuid?: string
}

/** The quote in the first piece that has it, with the words as the person has them. */
export function findQuote(
  pieces: readonly SentPiece[], quote: string, locate: (text: string, quote: string) => { start: number; end: number }[]
): FillQuote | null {
  for (const piece of pieces) {
    const hit = locate(piece.sent, quote)[0]
    if (!hit) continue
    return {
      sourceGuid: piece.sourceGuid, start: piece.start + hit.start, end: piece.start + hit.end,
      ...(piece.surveyCell ? { surveyCell: piece.surveyCell } : {}), ...(piece.selectionGuid ? { selectionGuid: piece.selectionGuid } : {}),
      text: Array.from(piece.original).slice(hit.start, hit.end).join('')
    }
  }
  return null
}
