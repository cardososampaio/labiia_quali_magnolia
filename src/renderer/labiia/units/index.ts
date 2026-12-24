/**
 * Units of text: what an analysis reads as one text.
 *
 * A document, a row of a spreadsheet, everything a person said, everything
 * coded with a code: every analysis asks here for the same units, so a
 * respondent or a case is the same text, with the same variables, in all of
 * them. Units can be limited to what some people said (the participants, but
 * not who interviews them).
 *
 * With whole documents and everyone's speech, the texts are exactly those
 * the lexical analyses always read, and their results don't change.
 */
import type { AnalysisInitData, PlainTextSelection, SurveyEntityRef } from '../../models/types'
import { stripFormatting } from '../../utils/strip-formatting'
import { sourceTypeFromFilename } from '../../utils/format-registry'
import { codepointSlice } from '../../utils/unicode'
import type { SubjectRef } from '../state/model'

export type UnitKind = 'document' | 'respondent' | 'case' | 'case-in-document' | 'code'

/** Whose speech is read: everyone's, the participants' only, or some cases'. */
export type Speech = 'all' | 'participants' | { caseGuids: string[] }

export interface UnitPart {
  sourceGuid: string
  /** Where it is, in code points: in the document, or in the cell. */
  start: number
  end: number
  surveyCell?: { respondentId: string; questionId: string }
  /** Its text, without formatting marks. */
  text: string
}

export interface AnalysisUnit {
  id: string
  kind: UnitKind
  label: string
  subject?: SubjectRef
  /** Passages that make up the unit, in order. An analysis that cuts text
   *  cuts each on its own: what follows may be from another place. */
  parts: UnitPart[]
  /** In IRaMuTeQ's form, *variable_value. */
  variables: string[]
  /** "YYYY", "YYYY-MM" or "YYYY-MM-DD". */
  date?: string
}

export interface UnitOptions {
  unit: UnitKind
  sourceGuids: string[]
  codeGuids?: string[]
  includeSubcodes?: boolean
  speech?: Speech
  /** Only the answers to these questions; none listed means all. */
  surveyQuestions?: SurveyEntityRef[]
  /** Documents: the spreadsheets among them in which each row is a text. */
  rowSources?: ReadonlySet<string>
}

export interface UnitsBuilt {
  units: AnalysisUnit[]
  /** What was asked for and holds no text. */
  skipped: { id: string; name: string }[]
  /** Units of codes: coded passages without text (areas of an image or PDF). */
  passagesWithoutText: number
  /** Units of codes: passages with text in each code, by guid. */
  passageCounts: Record<string, number>
}

type Source = AnalysisInitData['sources'][number]
type Cell = NonNullable<AnalysisInitData['surveyCodableCells']>[string][number]

// ── Variables ─────────────────────────────────────────────────────────

/** IRaMuTeQ variable part: no accents, spaces or punctuation (they would break *variable_value). */
export function variablePart(text: string): string {
  // The same names and values come back row after row.
  let part = variableParts.get(text)
  if (part === undefined) {
    part = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '').toLowerCase() || 'x'
    if (variableParts.size >= 100_000) variableParts.clear()
    variableParts.set(text, part)
  }
  return part
}
const variableParts = new Map<string, string>()

/**
 * Reads the date of a date tag as people type it (dd/mm/yyyy, mm/yyyy,
 * yyyy, or yyyy-mm-dd): returns "YYYY-MM-DD", "YYYY-MM" or "YYYY", or
 * undefined when it is not a valid date.
 */
export function parseTagDate(raw: string): string | undefined {
  const v = raw.trim()
  const pad = (n: string): string => n.padStart(2, '0')
  const ok = (y: number, m?: number, d?: number): boolean => {
    if (y < 1000 || y > 9999) return false
    if (m !== undefined && (m < 1 || m > 12)) return false
    if (d !== undefined && (d < 1 || d > new Date(Date.UTC(y, m!, 0)).getUTCDate())) return false
    return true
  }
  let m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m && ok(+m[3], +m[2], +m[1])) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`
  m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m && ok(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  m = v.match(/^(\d{1,2})[/.-](\d{4})$/)
  if (m && ok(+m[2], +m[1])) return `${m[2]}-${pad(m[1])}`
  m = v.match(/^(\d{4})-(\d{1,2})$/)
  if (m && ok(+m[1], +m[2])) return `${m[1]}-${pad(m[2])}`
  m = v.match(/^(\d{4})$/)
  if (m && ok(+m[1])) return m[1]
  return undefined
}

type Tag = AnalysisInitData['tags'][number]

export interface RawVariable {
  name: string
  value: string
  /** A name the program gives, not an attribute of the project. */
  fixed?: boolean
}

const SEP = '\u0000'

/** Characteristics by subject. A spreadsheet has thousands of rows, each
 *  with its own, so they are looked up, not searched for. */
const indexes = new WeakMap<AnalysisInitData, Map<string, Tag[]>>()
function tagsBySubject(data: AnalysisInitData): Map<string, Tag[]> {
  let index = indexes.get(data)
  if (index) return index
  index = new Map<string, Tag[]>()
  const add = (key: string, tag: Tag): void => { const list = index!.get(key); if (list) list.push(tag); else index!.set(key, [tag]) }
  for (const tag of data.tags ?? []) {
    for (const g of new Set(data.tagMembers?.[tag.guid] ?? [])) add(`document${SEP}${g}`, tag)
    for (const m of data.respondentTagMembers?.[tag.guid] ?? []) add(`respondent${SEP}${m.sourceGuid}${SEP}${m.id}`, tag)
    for (const g of data.labiia?.codeTagMembers[tag.guid] ?? []) add(`case${SEP}${g}`, tag)
  }
  indexes.set(data, index)
  return index
}

/**
 * The variables and date of a subject: its own characteristics and those of
 * what it is part of. A row has its spreadsheet's too, and a document that
 * is one person's from beginning to end has that person's.
 *
 * Names and values are as the person wrote them. The names that stand for a
 * kind of thing (caracteristica, pasta, caso) are marked `fixed`; they are
 * the same in every language, being part of the result.
 */
export function rawVariablesFor(ref: SubjectRef, data: AnalysisInitData): { pairs: RawVariable[]; date?: string } {
  const pairs: RawVariable[] = []
  let date: string | undefined
  const index = tagsBySubject(data)
  const catOf = categoriesByGuid(data)
  const fixed = (name: string, value: string): void => { pairs.push({ name, value, fixed: true }) }
  const take = (key: string): void => {
    for (const tag of index.get(key) ?? []) {
      const cat = tag.categoryGuid ? catOf.get(tag.categoryGuid) : undefined
      const value = (tag.value || tag.name || '').trim()
      if (!value) continue
      pairs.push(cat ? { name: cat.name, value } : { name: 'caracteristica', value, fixed: true })
      if (cat?.type === 'date' && date === undefined) date = parseTagDate(value)
    }
  }
  if (ref.kind === 'case') {
    const name = data.labiia?.cases.find((c) => c.codeGuid === ref.codeGuid)?.name
    if (name) fixed('caso', name)
    take(`case${SEP}${ref.codeGuid}`)
  } else {
    if (ref.kind === 'respondent') take(`respondent${SEP}${ref.sourceGuid}${SEP}${ref.id}`)
    take(`document${SEP}${ref.sourceGuid}`)
    for (const c of data.labiia?.cases ?? []) if (c.wholeSourceGuids.includes(ref.sourceGuid)) take(`case${SEP}${c.codeGuid}`)
    const folderGuid = data.sourceFolder?.[ref.sourceGuid]
    const folder = folderGuid ? (data.folders ?? []).find((f) => f.guid === folderGuid) : undefined
    if (folder) fixed('pasta', folder.name)
  }
  return { pairs, date }
}

/** The same in IRaMuTeQ's form, *variable_value. */
export function variablesFor(ref: SubjectRef, data: AnalysisInitData): { variables: string[]; date?: string } {
  const { pairs, date } = rawVariablesFor(ref, data)
  return { variables: [...new Set(pairs.map((p) => `*${variablePart(p.name)}_${variablePart(p.value)}`))].sort(), date }
}

const categoryIndexes = new WeakMap<AnalysisInitData, Map<string, AnalysisInitData['categories'][number]>>()
function categoriesByGuid(data: AnalysisInitData): Map<string, AnalysisInitData['categories'][number]> {
  let index = categoryIndexes.get(data)
  if (!index) categoryIndexes.set(data, (index = new Map((data.categories ?? []).map((c) => [c.guid, c]))))
  return index
}

// ── The text of a document ────────────────────────────────────────────

const cellKey = (c: { respondentId: string; questionId: string }): string => `${c.respondentId}${SEP}${c.questionId}`

/** One document's text, read by place. */
class SourceText {
  private points?: string[]
  private byCell?: Map<string, Cell>
  readonly cells: Cell[]
  readonly raw: string
  private readonly format: ReturnType<typeof sourceTypeFromFilename>

  constructor(readonly source: Source, data: AnalysisInitData, questions: SurveyEntityRef[] | undefined) {
    // The raw text of a spreadsheet holds headers and closed answers, which
    // are not running text: only its open answers are read.
    const all = source.sourceType === 'survey' ? data.surveyCodableCells?.[source.guid] ?? [] : []
    const own = questions?.filter((q) => q.sourceGuid === source.guid).map((q) => q.id)
    this.cells = own?.length ? all.filter((c) => own.includes(c.questionId)) : all
    this.raw = source.sourceType === 'image' ? '' : data.sourceContents[source.guid] ?? ''
    this.format = sourceTypeFromFilename(source.name)
  }

  get isTable(): boolean {
    return this.source.sourceType === 'survey'
  }

  /** The whole text: of a spreadsheet, each open answer. */
  whole(): UnitPart[] {
    if (this.isTable) return this.cells.map((c) => this.cellPart(c, 0, length(c.text)))
    return this.raw ? [{ sourceGuid: this.source.guid, start: 0, end: length(this.raw), text: this.plain(this.raw) }] : []
  }

  /** The text of a stretch, or undefined where there is none (a cell that is not read, or no longer there). */
  between(start: number, end: number, cell?: PlainTextSelection['surveyCell']): UnitPart | undefined {
    if (cell) {
      this.byCell ??= new Map(this.cells.map((c) => [cellKey(c), c]))
      const found = this.byCell.get(cellKey(cell))
      return found && this.cellPart(found, start, end)
    }
    this.points ??= [...this.raw]
    return { sourceGuid: this.source.guid, start, end, text: this.plain(this.points.slice(start, end).join('')) }
  }

  private cellPart(c: Cell, start: number, end: number): UnitPart {
    // A whole cell is its text; cutting it character by character is for passages.
    const text = start === 0 && end >= length(c.text) ? c.text : codepointSlice(c.text, start, end)
    return { sourceGuid: this.source.guid, start, end, surveyCell: { respondentId: c.respondentId, questionId: c.questionId }, text }
  }

  private plain(text: string): string {
    return text && this.format !== 'text' ? stripFormatting(text, this.format) : text
  }
}

/** Length in code points, which selections count in. */
function length(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0xdc00 || c > 0xdfff) n++
  }
  return n
}

const hasText = (parts: UnitPart[]): boolean => parts.some((p) => p.text.trim())

// ── Whose speech ──────────────────────────────────────────────────────

/** Where some cases speak in a document: everywhere, or by cell ('' for the
 *  text itself) in stretches that don't overlap, in order. */
type Reach = 'everywhere' | Map<string, { start: number; end: number; cell?: PlainTextSelection['surveyCell'] }[]>

function reachOf(cases: ReadonlySet<string>, sourceGuid: string, data: AnalysisInitData): Reach {
  if (data.labiia?.cases.some((c) => cases.has(c.codeGuid) && c.wholeSourceGuids.includes(sourceGuid))) return 'everywhere'
  const out: Exclude<Reach, 'everywhere'> = new Map()
  const spoken = (data.labiia?.caseSelections[sourceGuid] ?? [])
    .filter((s) => s.endPosition > s.startPosition && s.codings.some((c) => cases.has(c.codeGuid)))
    .sort((a, b) => a.startPosition - b.startPosition || a.endPosition - b.endPosition)
  for (const s of spoken) {
    const key = s.surveyCell ? cellKey(s.surveyCell) : ''
    const list = out.get(key) ?? []
    const last = list[list.length - 1]
    if (last && s.startPosition <= last.end) last.end = Math.max(last.end, s.endPosition)
    else list.push({ start: s.startPosition, end: s.endPosition, cell: s.surveyCell })
    out.set(key, list)
  }
  return out
}

/** What of a document is said by those the reach is of. */
function spokenParts(text: SourceText, reach: Reach): UnitPart[] {
  if (reach === 'everywhere') return text.whole()
  const stretches = text.isTable
    ? text.cells.flatMap((c) => reach.get(cellKey(c)) ?? [])
    : reach.get('') ?? []
  return stretches.flatMap((s) => text.between(s.start, s.end, s.cell) ?? [])
}

/** The cases whose speech is read, or null for everything in the documents. */
function speakers(speech: Speech | undefined, data: AnalysisInitData): Set<string> | null {
  if (!speech || speech === 'all') return null
  if (speech !== 'participants') return new Set(speech.caseGuids)
  return new Set((data.labiia?.cases ?? []).filter((c) => c.role === 'participant').map((c) => c.codeGuid))
}

// ── Units ─────────────────────────────────────────────────────────────

export function respondentUnitId(sourceGuid: string, respondentId: string): string {
  return `${sourceGuid}${SEP}resp${SEP}${respondentId}`
}

/** The chosen codes, plus all their subcodes when `includeSubcodes`. */
export function expandCodes(data: Pick<AnalysisInitData, 'codes'>, codeGuids: string[], includeSubcodes: boolean): Set<string> {
  const chosen = new Set(codeGuids)
  if (!includeSubcodes) return chosen
  const children = new Map<string, string[]>()
  for (const c of data.codes ?? []) if (c.parentGuid) children.set(c.parentGuid, [...(children.get(c.parentGuid) ?? []), c.guid])
  const stack = [...chosen]
  while (stack.length) for (const k of children.get(stack.pop()!) ?? []) if (!chosen.has(k)) { chosen.add(k); stack.push(k) }
  return chosen
}

/** The units, with documents in project order. */
export function buildUnits(data: AnalysisInitData, opts: UnitOptions): UnitsBuilt {
  const wanted = new Set(opts.sourceGuids)
  const texts = data.sources.filter((s) => wanted.has(s.guid)).map((s) => new SourceText(s, data, opts.surveyQuestions))
  const heard = speakers(opts.speech, data)
  const partsOf = (text: SourceText): UnitPart[] => (heard ? spokenParts(text, reachOf(heard, text.source.guid, data)) : text.whole())
  const out: UnitsBuilt = { units: [], skipped: [], passagesWithoutText: 0, passageCounts: {} }
  const add = (unit: AnalysisUnit): void => {
    if (hasText(unit.parts)) out.units.push(unit)
    else out.skipped.push({ id: unit.id, name: unit.label })
  }

  switch (opts.unit) {
    case 'document':
    case 'respondent':
      for (const text of texts) {
        const { guid, name } = text.source
        if (text.isTable && (opts.unit === 'respondent' || opts.rowSources?.has(guid))) addRespondents(text, partsOf(text), data, add)
        else {
          const subject: SubjectRef = { kind: 'document', sourceGuid: guid }
          add({ id: guid, kind: 'document', label: name, subject, parts: partsOf(text), ...variablesFor(subject, data) })
        }
      }
      break
    case 'case':
    case 'case-in-document':
      for (const c of data.labiia?.cases ?? []) {
        if (heard && !heard.has(c.codeGuid)) continue
        const subject: SubjectRef = { kind: 'case', codeGuid: c.codeGuid }
        const own = variablesFor(subject, data)
        const said = texts.map((text) => ({ text, parts: spokenParts(text, reachOf(new Set([c.codeGuid]), text.source.guid, data)) }))
        if (opts.unit === 'case') {
          add({ id: `case:${c.codeGuid}`, kind: 'case', label: c.name, subject, parts: said.flatMap((s) => s.parts), ...own })
          continue
        }
        for (const { text, parts } of said) {
          if (!hasText(parts)) continue
          const { guid, name } = text.source
          const doc = variablesFor({ kind: 'document', sourceGuid: guid }, data)
          add({
            id: `case:${c.codeGuid}${SEP}in${SEP}${guid}`, kind: 'case-in-document', label: `${c.name} · ${name}`, subject, parts,
            variables: [...new Set([...own.variables, ...doc.variables])].sort(), date: own.date ?? doc.date
          })
        }
      }
      break
    case 'code':
      addCodes(texts, heard, opts, data, out)
  }
  return out
}

/** A unit for each row of a spreadsheet: its open answers. */
function addRespondents(text: SourceText, parts: UnitPart[], data: AnalysisInitData, add: (unit: AnalysisUnit) => void): void {
  const { guid, name } = text.source
  const labels = data.surveyEntityLabels?.[guid]?.respondents ?? {}
  const byRow = new Map<string, UnitPart[]>(text.cells.map((c) => [c.respondentId, []]))
  for (const p of parts) if (p.surveyCell) byRow.get(p.surveyCell.respondentId)?.push(p)
  for (const [id, answers] of byRow) {
    const subject: SubjectRef = { kind: 'respondent', sourceGuid: guid, id }
    add({
      id: respondentUnitId(guid, id), kind: 'respondent', label: `${name} · ${labels[id] ?? id}`, subject,
      parts: answers.filter((p) => p.text.trim()), ...variablesFor(subject, data)
    })
  }
}

/**
 * A unit for each chosen code: all its passages. A passage coded with two
 * chosen codes goes into both texts, so each code is complete; within one
 * code the same span counts once, even when coded twice or by both a parent
 * and its child. It carries only *codigo_name: it mixes documents, so it has
 * no document variables and no date.
 */
function addCodes(texts: SourceText[], heard: Set<string> | null, opts: UnitOptions, data: AnalysisInitData, out: UnitsBuilt): void {
  const codeByGuid = new Map((data.codes ?? []).map((c) => [c.guid, c]))
  // A passage without text counts once, however many chosen codes hold it.
  const textless = new Set<string>()
  const reaches = new Map(heard ? texts.map((t) => [t, reachOf(heard, t.source.guid, data)]) : [])
  for (const codeGuid of new Set(opts.codeGuids ?? [])) {
    const code = codeByGuid.get(codeGuid)
    if (!code) continue
    const members = expandCodes(data, [codeGuid], opts.includeSubcodes ?? false)
    const parts: UnitPart[] = []
    let passages = 0
    for (const text of texts) {
      const guid = text.source.guid
      const coded = (data.sourceSelections?.[guid] ?? [])
        .filter((sel) => sel.codings.some((c) => members.has(c.codeGuid)))
        .sort((a, b) => a.startPosition - b.startPosition || a.endPosition - b.endPosition)
      const reach = reaches.get(text)
      const seen = new Set<string>()
      for (const sel of coded) {
        const key = `${guid}|${sel.surveyCell?.respondentId ?? ''}|${sel.surveyCell?.questionId ?? ''}|${sel.startPosition}|${sel.endPosition}`
        if (seen.has(key)) continue
        seen.add(key)
        if (!text.between(sel.startPosition, sel.endPosition, sel.surveyCell)?.text.trim()) { textless.add(key); continue }
        const heardParts = said(sel, reach).flatMap((s) => text.between(s.start, s.end, sel.surveyCell) ?? []).filter((p) => p.text.trim())
        if (heardParts.length === 0) continue
        parts.push(...heardParts)
        passages++
      }
    }
    out.passageCounts[codeGuid] = passages
    const id = `code:${codeGuid}`
    if (parts.length === 0) out.skipped.push({ id, name: code.name })
    else out.units.push({ id, kind: 'code', label: code.name, parts, variables: [`*codigo_${variablePart(code.name)}`] })
  }
  out.passagesWithoutText = textless.size
}

/** The stretches of a passage within a reach (all of it when there is none). */
function said(sel: PlainTextSelection, reach: Reach | undefined): { start: number; end: number }[] {
  const { startPosition: start, endPosition: end } = sel
  if (!reach || reach === 'everywhere') return [{ start, end }]
  return (reach.get(sel.surveyCell ? cellKey(sel.surveyCell) : '') ?? [])
    .map((s) => ({ start: Math.max(start, s.start), end: Math.min(end, s.end) })).filter((s) => s.start < s.end)
}
