/**
 * Text units — what the lexical analyses read.
 *
 * A unit is one piece of running text with an id and a name: one document
 * (an IRaMuTeQ "text", UCI), or one code with all its passages when the
 * analyses run over codes. Corpus preparation and the tests only ever see
 * units. They are built with everyone else's, in labiia/units.
 */
import type { AnalysisInitData } from '../../models/types'
import { buildUnits, variablesFor, type AnalysisUnit } from '../../labiia/units'

export { expandCodes, parseTagDate, variablePart } from '../../labiia/units'

export type LexicalSource = 'documents' | 'codes'

export interface TextUnit {
  /** Document guid (or, for codes, the passage id). */
  id: string
  name: string
  /** The document a coded passage comes from (absent for whole documents, whose name is the document). */
  document?: string
  text: string
  /**
   * For a code, its passages one by one (text is them joined by line
   * breaks). Each passage is cut into segments on its own, so a segment or
   * an n-gram never joins the end of one passage to the start of the next,
   * which may come from another document.
   */
  parts?: string[]
  /** 'code' when the unit gathers the passages of one code. */
  kind?: 'code'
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

/**
 * The plain text of each chosen document, in project order: formatting
 * syntax removed, and for surveys only the open-ended answers (the raw CSV
 * holds headers and closed answers, which are not running text).
 */
export function documentUnits(data: AnalysisInitData, sourceGuids: string[]): UnitsResult {
  const { units, skipped } = buildUnits(data, { unit: 'document', sourceGuids })
  return { units: units.map((u) => ({ id: u.id, name: u.label, text: textOf(u), variables: u.variables, date: u.date })), skipped }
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
