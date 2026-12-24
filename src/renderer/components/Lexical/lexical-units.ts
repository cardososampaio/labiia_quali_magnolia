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
import { casesHeard } from '../../labiia/cases/scope'
import type { LexicalUnitOfTable } from '../../labiia/state/model'
import { applySurveyCellScope } from '../Analysis/analysis-helpers'

export { expandCodes, parseTagDate, variablePart } from '../../labiia/units'

export type LexicalSource = 'documents' | 'codes'

/** What one text is. A saved analysis says it in two fields: `source`, as
 *  always, and `unit` only for what `source` can't say. */
export type LexicalUnit = 'document' | 'respondent' | 'case' | 'case-in-document' | 'code'
export type SavedLexicalUnit = 'respondent' | 'case' | 'case-in-document'

/** What of each text is read. With neither, everything, as it is written; a
 *  saved analysis names only what it turned on. */
export interface LexicalReading {
  /** Only what the participants say: not who moderates, nor what is no one's. */
  participantsOnly?: boolean
  /** Without the speaker labels and timestamps of conversations. */
  ignoreLabels?: boolean
}

function readingOptions(reading: LexicalReading | undefined): Pick<UnitOptions, 'speech' | 'stripSpeakerLabels'> {
  return {
    ...(reading?.participantsOnly ? { speech: 'participants' as const } : {}),
    ...(reading?.ignoreLabels ? { stripSpeakerLabels: true } : {})
  }
}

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
  extra: { rowSources?: ReadonlySet<string>; codeGuids?: string[]; includeSubcodes?: boolean } & LexicalReading = {}
): UnitOptions {
  const own = { sourceGuids, ...readingOptions(extra) }
  switch (unit) {
    case 'document': return { unit: 'document', ...own, rowSources: extra.rowSources }
    case 'code': return { unit: 'code', ...own, codeGuids: extra.codeGuids, includeSubcodes: extra.includeSubcodes }
    default: return { unit, ...own }
  }
}

export interface TextUnit {
  /** Document guid (or, for codes, the passage id). */
  id: string
  name: string
  /** The document a unit comes from when its name isn't the document's: the
   *  spreadsheet of a row, or where a case said it. The analyses name their
   *  *doc_ variable after it, so thousands of rows don't make thousands of
   *  variables. */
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
export function documentUnits(data: AnalysisInitData, sourceGuids: string[], rowSources?: ReadonlySet<string>, reading?: LexicalReading): UnitsResult {
  const built = buildUnits(data, lexicalUnitOptions('document', sourceGuids, { rowSources, ...reading }))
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
  // A row left out because of who speaks in it is not a row without text.
  for (const guid of rowSources) {
    for (const c of scoped.surveyCodableCells?.[guid] ?? []) if (c.text.trim()) withText.add(rowUnitId(guid, c.respondentId))
  }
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
export function caseUnits(data: AnalysisInitData, sourceGuids: string[], reading?: LexicalReading): UnitsResult {
  const built = buildUnits(data, lexicalUnitOptions('case', sourceGuids, reading))
  const nameOf = namer()
  return {
    units: built.units.map((u): TextUnit => ({
      id: u.id, name: nameOf(u.label), kind: 'code', text: textOf(u), parts: u.parts.map((p) => p.text), variables: u.variables, date: u.date
    })),
    skipped: built.skipped
  }
}

/** Without the NUL of the factory's ids, as for rows. */
export function caseInDocumentId(caseGuid: string, sourceGuid: string): string {
  return `case:${caseGuid}|in|${sourceGuid}`
}

/** A text for what each case says in each of the chosen documents. It has the
 *  case's variables and the document's, and counts for its document. */
export function caseInDocumentUnits(data: AnalysisInitData, sourceGuids: string[], reading?: LexicalReading): UnitsResult {
  const built = buildUnits(data, lexicalUnitOptions('case-in-document', sourceGuids, reading))
  const documents = new Map(data.sources.map((s) => [s.guid, s.name]))
  const nameOf = namer()
  return {
    units: built.units.map((u): TextUnit => {
      const { sourceGuid } = u.parts[0]
      const caseGuid = u.subject?.kind === 'case' ? u.subject.codeGuid : ''
      return {
        id: caseInDocumentId(caseGuid, sourceGuid), name: nameOf(u.label), document: documents.get(sourceGuid),
        text: textOf(u), parts: u.parts.map((p) => p.text), variables: u.variables, date: u.date
      }
    }),
    skipped: built.skipped
  }
}

/**
 * The chosen documents with text that reading only participants leaves out
 * whole, so the screen can say so: those where no one is identified, and
 * those where only others speak.
 */
export function leftOutBySpeech(data: AnalysisInitData, sourceGuids: string[]): { noSpeakers: Set<string>; noParticipants: Set<string> } {
  const chosen = new Set(sourceGuids)
  const participants = new Set((data.labiia?.cases ?? []).filter((c) => c.role === 'participant').map((c) => c.codeGuid))
  const noSpeakers = new Set<string>()
  const noParticipants = new Set<string>()
  for (const s of data.sources) {
    if (!chosen.has(s.guid) || s.sourceType === 'image') continue
    const written = s.sourceType === 'survey'
      ? !!data.surveyCodableCells?.[s.guid]?.some((c) => c.text.trim())
      : !!data.sourceContents[s.guid]?.trim()
    if (!written) continue
    const heard = casesHeard(data, s.guid)
    if (heard.length === 0) noSpeakers.add(s.guid)
    else if (!heard.some((c) => participants.has(c))) noParticipants.add(s.guid)
  }
  return { noSpeakers, noParticipants }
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

/**
 * What a result depends on for reading only part of each text. Who speaks can
 * change without the list of texts changing, so what is read is summed up too.
 * With everything read as written this adds nothing, so earlier results do not
 * look outdated.
 */
export function readingSignature(reading: LexicalReading, units: TextUnit[]): { participantsOnly?: true; ignoreLabels?: true; read?: string } {
  if (!reading.participantsOnly && !reading.ignoreLabels) return {}
  return {
    ...(reading.participantsOnly ? { participantsOnly: true as const } : {}),
    ...(reading.ignoreLabels ? { ignoreLabels: true as const } : {}),
    read: hash53(units.map((u) => u.text).join('\u0001'))
  }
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
export function codeUnits(data: AnalysisInitData, sourceGuids: string[], codeGuids: string[], includeSubcodes: boolean, reading?: LexicalReading): CodeUnitsResult {
  const { units, skipped, passagesWithoutText, passageCounts } = buildUnits(data, lexicalUnitOptions('code', sourceGuids, { codeGuids, includeSubcodes, ...reading }))
  return {
    units: units.map((u) => ({ id: u.id, name: u.label, kind: 'code', text: textOf(u), parts: u.parts.map((p) => p.text), variables: u.variables })),
    skipped: [],
    passagesWithoutText,
    passageCounts,
    codesWithoutText: skipped.map((s) => s.name)
  }
}
