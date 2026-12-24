/**
 * Text units — what the lexical analyses read.
 *
 * A unit is one piece of running text with an id and a name (an IRaMuTeQ
 * "text", UCI): a document, a row of a spreadsheet, everything of a case, or
 * a code with all its passages. Corpus preparation and the tests only ever
 * see units. They are built with everyone else's, in labiia/units.
 */
import type { AnalysisInitData } from '../../models/types'
import { buildUnits, variablesFor, type AnalysisUnit, type UnitOptions } from '../../labiia/units'
import type { LexicalUnitOfTable } from '../../labiia/state/model'
import { applySurveyCellScope } from '../Analysis/analysis-helpers'

export { expandCodes, parseTagDate, variablePart } from '../../labiia/units'

export type LexicalSource = 'documents' | 'codes'

/** What one text is. A saved analysis says it in two fields: `source`, as
 *  always, and `unit` only for what `source` can't say. */
export type LexicalUnit = 'document' | 'respondent' | 'case' | 'code'
export type SavedLexicalUnit = 'respondent' | 'case'

export function lexicalUnitOf(source: LexicalSource | undefined, unit: SavedLexicalUnit | undefined): LexicalUnit {
  return source === 'codes' ? 'code' : unit ?? 'document'
}

export type TableUnits = Record<string, LexicalUnitOfTable>

/**
 * What a spreadsheet is to an analysis of documents: what the analysis
 * recorded for it, else the project's choice. An analysis saved before there
 * was a choice (saved, with nothing recorded) read every spreadsheet as one
 * text, and goes on doing so.
 */
export function tableUnitFor(
  sourceGuid: string,
  analysis: { saved: boolean; tableUnits?: TableUnits },
  project: Record<string, { lexicalUnit: LexicalUnitOfTable }>
): LexicalUnitOfTable {
  const own = analysis.tableUnits?.[sourceGuid]
  if (own) return own === 'row' ? 'row' : 'whole'
  if (analysis.saved && !analysis.tableUnits) return 'whole'
  return project[sourceGuid]?.lexicalUnit ?? 'whole'
}

/** What the factory is asked for. */
export function lexicalUnitOptions(
  unit: LexicalUnit,
  sourceGuids: string[],
  extra: { rowSources?: ReadonlySet<string>; codeGuids?: string[]; includeSubcodes?: boolean } = {}
): UnitOptions {
  switch (unit) {
    case 'document': return { unit: 'document', sourceGuids, rowSources: extra.rowSources }
    case 'respondent': return { unit: 'respondent', sourceGuids }
    case 'case': return { unit: 'case', sourceGuids }
    case 'code': return { unit: 'code', sourceGuids, codeGuids: extra.codeGuids, includeSubcodes: extra.includeSubcodes }
  }
}

export interface TextUnit {
  /** Document guid (or, for codes, the passage id). */
  id: string
  name: string
  /** The document a unit comes from when its name isn't the document's: the
   *  spreadsheet of a row. The analyses name their *doc_ variable after it, so
   *  thousands of rows don't make thousands of variables. */
  document?: string
  text: string
  /**
   * For a code, its passages one by one (text is them joined by line
   * breaks). Each passage is cut into segments on its own, so a segment or
   * an n-gram never joins the end of one passage to the start of the next,
   * which may come from another document.
   */
  parts?: string[]
  /** 'code' when the unit gathers the passages of one code (or of the code of a case). */
  kind?: 'code'
  /** A row of a spreadsheet. */
  row?: true
  /**
   * The document's variables in IRaMuTeQ's form (*variable_value): one per
   * tag on the document (tag category, or "etiqueta" without category, and
   * the tag's value) and one for its folder (*pasta_name).
   */
  variables: string[]
  /** Date from a tag of a date category: "YYYY", "YYYY-MM" or "YYYY-MM-DD". */
  date?: string
}

const textOf = (unit: AnalysisUnit): string => unit.parts.map((p) => p.text).join('\n')

/** Variables and date of one document, from its tags and folder. */
export function documentVariables(data: AnalysisInitData, sourceGuid: string): { variables: string[]; date?: string } {
  return variablesFor({ kind: 'document', sourceGuid }, data)
}

export interface UnitsResult {
  units: TextUnit[]
  /** Chosen documents left out because they hold no text (images, empty files). */
  skipped: { id: string; name: string }[]
}

/** Names are told apart, because the analyses label rows and columns with them. */
function namer(): (name: string) => string {
  const used = new Set<string>()
  const next = new Map<string, number>()
  return (name) => {
    let out = name
    let n = next.get(name) ?? 2
    while (used.has(out)) out = `${name} (${n++})`
    next.set(name, n)
    used.add(out)
    return out
  }
}

/** Without the NUL the factory separates its ids with: these go to files R reads. */
export function rowUnitId(sourceGuid: string, respondentId: string): string {
  return `${sourceGuid}|row|${respondentId}`
}

/**
 * The plain text of each chosen document, in project order: formatting
 * syntax removed, and for surveys only the open-ended answers (the raw CSV
 * holds headers and closed answers, which are not running text). The
 * spreadsheets in `rowSources` give a unit for each row instead of one.
 *
 * `skipped` lists what was left out for holding no text, rows apart: see
 * `rowsWithoutText`.
 */
export function documentUnits(data: AnalysisInitData, sourceGuids: string[], rowSources?: ReadonlySet<string>): UnitsResult {
  const built = buildUnits(data, { unit: 'document', sourceGuids, rowSources })
  const sheet = new Map(rowSources?.size ? data.sources.map((s) => [s.guid, s.name]) : [])
  const nameOf = namer()
  const units = built.units.map((u): TextUnit => {
    if (u.subject?.kind !== 'respondent') return { id: u.id, name: u.label, text: textOf(u), variables: u.variables, date: u.date }
    const { sourceGuid, id } = u.subject
    return {
      id: rowUnitId(sourceGuid, id), name: nameOf(u.label), document: sheet.get(sourceGuid), row: true,
      text: textOf(u), variables: u.variables, date: u.date
    }
  })
  return { units, skipped: built.skipped.filter((s) => !s.id.includes('\u0000resp\u0000')) }
}

/**
 * How many rows of the spreadsheets read by row are left out for having no
 * text, among those the document filter lets through. A row without any
 * answer has no cell, so it is counted from the rows themselves.
 */
export function rowsWithoutText(
  data: AnalysisInitData,
  scoped: AnalysisInitData,
  docFilter: Parameters<typeof applySurveyCellScope>[1],
  rowSources: ReadonlySet<string>,
  units: TextUnit[]
): number {
  const withText = new Set(units.map((u) => u.id))
  let count = 0
  const unsure: NonNullable<AnalysisInitData['surveyCodableCells']> = {}
  for (const guid of rowSources) {
    const labels = data.surveyEntityLabels?.[guid]
    if (!labels) continue
    const missing = Object.keys(labels.respondents).filter((id) => !withText.has(rowUnitId(guid, id)))
    // Untouched cells: the filter says nothing about this spreadsheet's rows.
    if (scoped.surveyCodableCells?.[guid] === data.surveyCodableCells?.[guid]) count += missing.length
    else {
      const questions = Object.keys(labels.questions)
      unsure[guid] = missing.flatMap((respondentId) => questions.map((questionId) => ({ respondentId, questionId, text: '' })))
    }
  }
  if (Object.keys(unsure).length > 0) {
    // Which of them the filter lets through: it is asked about stand-in cells.
    const kept = applySurveyCellScope({ ...data, sourceSelections: {}, surveyCodableCells: unsure }, docFilter).surveyCodableCells!
    for (const guid of Object.keys(unsure)) count += new Set(kept[guid].map((c) => c.respondentId)).size
  }
  return count
}

/** A text for each case: everything that is its in the chosen documents. Its
 *  passages are cut one by one, as a code's are. */
export function caseUnits(data: AnalysisInitData, sourceGuids: string[]): UnitsResult {
  const built = buildUnits(data, { unit: 'case', sourceGuids })
  const nameOf = namer()
  return {
    units: built.units.map((u): TextUnit => ({
      id: u.id, name: nameOf(u.label), kind: 'code', text: textOf(u), parts: u.parts.map((p) => p.text), variables: u.variables, date: u.date
    })),
    skipped: built.skipped
  }
}

/**
 * What of the units a result depends on, besides their text: which they are,
 * their variables and dates. Thousands of rows would weigh megabytes in every
 * saved result, so they are summed up in a number.
 */
export function unitsSignature(units: TextUnit[]): unknown {
  const list = units.map((u) => [u.id, u.variables, u.date])
  return units.some((u) => u.row) ? { texts: list.length, hash: hash53(JSON.stringify(list)) } : list
}

/** A 53-bit string hash (cyrb53): enough to tell a list of texts changed. */
function hash53(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

export interface CodeUnitsResult extends UnitsResult {
  /** Coded passages left out because they hold no text (image or PDF areas). */
  passagesWithoutText: number
  /** Passages with text gathered into each chosen code's text, by code guid. */
  passageCounts: Record<string, number>
  /** Chosen codes left out because none of their passages in the chosen documents holds text. */
  codesWithoutText: string[]
}

/**
 * Codes as text units (the "Codes" source): each chosen code becomes one
 * text gathering all its passages in the chosen documents, so the analyses
 * that compare texts (LDA topics, Thematic map documents, CHD variables)
 * compare codes. With `includeSubcodes`, a code's text also holds its
 * subcodes' passages.
 */
export function codeUnits(data: AnalysisInitData, sourceGuids: string[], codeGuids: string[], includeSubcodes: boolean): CodeUnitsResult {
  const { units, skipped, passagesWithoutText, passageCounts } = buildUnits(data, { unit: 'code', sourceGuids, codeGuids, includeSubcodes })
  return {
    units: units.map((u) => ({ id: u.id, name: u.label, kind: 'code', text: textOf(u), parts: u.parts.map((p) => p.text), variables: u.variables })),
    skipped: [],
    passagesWithoutText,
    passageCounts,
    codesWithoutText: skipped.map((s) => s.name)
  }
}
