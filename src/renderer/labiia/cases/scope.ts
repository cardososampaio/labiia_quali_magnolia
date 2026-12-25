/**
 * Reading only what some cases say: in the counts, percentages and words of
 * the analyses, and in the results of a query.
 *
 * A coded passage counts when any of its text is said by them, and is then
 * shown whole: cutting what the researcher coded would misquote it. What it
 * is measured against is their speech only, so 100% is everything they say.
 * A mark on an image, a page or a timeline has no text and says nothing of
 * who speaks, so it counts only where the whole document does.
 */
import type { AnalysisInitData, PlainTextSelection, QueryResult, TextSource, Code } from '../../models/types'
import type { AnalysisCase, LabiiaAnalysisData } from '../system-codes/analysis-data'
import { SYSTEM_ROOT_GUID, systemFamilies } from '../system-codes'
import { codePoints, type CodePoints } from '../text-match/positions'
import { saidOf } from './said-parts'
import { Reach, casePassages, common, firstAfter, joined, type CaseLimit, type CaseScope, type Stretch } from './reach'

export type { CaseLimit, CaseScope } from './reach'

// ── Who speaks in each document ───────────────────────────────────────

export interface Speakers {
  /** Every case with something to say in the document. */
  cases: ReadonlySet<string>
  /** Those the document is of, from beginning to end. */
  owners: readonly string[]
}

type CaseData = Pick<LabiiaAnalysisData, 'caseSelections'> & { cases: Pick<AnalysisCase, 'codeGuid' | 'wholeSourceGuids'>[] }

const speakerIndexes = new WeakMap<CaseData, Map<string, Speakers>>()

/** By document guid. A document no one is identified in is not there. */
export function speakersByDocument(labiia: CaseData | undefined): Map<string, Speakers> {
  if (!labiia) return new Map()
  const known = speakerIndexes.get(labiia)
  if (known) return known
  const owners = new Map<string, string[]>()
  for (const c of labiia.cases) for (const g of c.wholeSourceGuids) owners.set(g, [...(owners.get(g) ?? []), c.codeGuid])
  const index = new Map<string, Speakers>()
  for (const g of new Set([...owners.keys(), ...Object.keys(labiia.caseSelections)])) {
    const cases = new Set(owners.get(g))
    for (const s of labiia.caseSelections[g] ?? []) if (s.endPosition > s.startPosition) for (const c of s.codings) cases.add(c.codeGuid)
    if (cases.size > 0) index.set(g, { cases, owners: owners.get(g) ?? [] })
  }
  speakerIndexes.set(labiia, index)
  return index
}

/** The cases heard in each document of `data`, which may be limited already. */
export function casesHeard(data: Pick<AnalysisInitData, 'labiia' | 'caseLimits'>, sourceGuid: string): string[] {
  const speakers = speakersByDocument(data.labiia).get(sourceGuid)
  if (!speakers) return []
  const limit = data.caseLimits?.[sourceGuid]
  return limit ? limit.cases.filter((c) => speakers.cases.has(c)) : [...speakers.cases]
}

// ── Limits ────────────────────────────────────────────────────────────

const nothing = (limit: CaseLimit): boolean => limit.cases.length === 0 && !limit.rest

/** Everything in a document, said as a limit. */
export function fullLimit(speakers: Speakers | undefined): CaseLimit {
  return { cases: [...speakers?.cases ?? []], rest: !speakers?.owners.length, ...(speakers?.owners.length ? { owners: [...speakers.owners] } : {}) }
}

/** What these cases say, in the documents they are heard in (of `sourceGuids`, when given). */
export function scopeOfCases(labiia: CaseData | undefined, caseGuids: Iterable<string>, sourceGuids?: Iterable<string>): CaseScope {
  const chosen = new Set(caseGuids)
  const index = speakersByDocument(labiia)
  const scope: CaseScope = {}
  for (const g of sourceGuids ?? index.keys()) {
    const speakers = index.get(g)
    const cases = speakers ? [...speakers.cases].filter((c) => chosen.has(c)) : []
    if (cases.length > 0) scope[g] = { cases, ...(speakers!.owners.length ? { owners: [...speakers!.owners] } : {}) }
  }
  return scope
}

function make(cases: string[], rest: boolean, a: CaseLimit, b: CaseLimit): CaseLimit {
  const owners = a.owners ?? b.owners
  return { cases, ...(rest ? { rest } : {}), ...(owners ? { owners } : {}) }
}

export function bothLimits(a: CaseLimit, b: CaseLimit): CaseLimit {
  const other = new Set(b.cases)
  return make(a.cases.filter((c) => other.has(c)), !!a.rest && !!b.rest, a, b)
}

export function eitherLimit(a: CaseLimit, b: CaseLimit): CaseLimit {
  return make([...new Set([...a.cases, ...b.cases])], !!a.rest || !!b.rest, a, b)
}

export function limitWithout(a: CaseLimit, b: CaseLimit): CaseLimit {
  const other = new Set(b.cases)
  return make(a.cases.filter((c) => !other.has(c)), !!a.rest && !b.rest, a, b)
}

/** Both limits at once. A document only one of them names has that one's. */
export function bothScopes(a: CaseScope | undefined, b: CaseScope | undefined): CaseScope | undefined {
  if (!a || !b) return a ?? b
  const out: CaseScope = { ...a }
  for (const [g, limit] of Object.entries(b)) out[g] = a[g] ? bothLimits(a[g], limit) : limit
  return out
}

/** The documents that a scope leaves with something to read. */
export function documentsLeft(sourceGuids: string[], scope: CaseScope | undefined): string[] {
  return scope ? sourceGuids.filter((g) => !scope[g] || !nothing(scope[g])) : sourceGuids
}

/** What several columns cover together: a document whole in any of them is whole. */
export function scopeOfColumns(columns: { sourceGuids: string[]; caseScope?: CaseScope }[]): CaseScope | undefined {
  const whole = new Set<string>()
  const scope: CaseScope = {}
  for (const col of columns) {
    for (const g of col.sourceGuids) {
      const limit = col.caseScope?.[g]
      if (!limit) whole.add(g)
      else scope[g] = scope[g] ? eitherLimit(scope[g], limit) : limit
    }
  }
  for (const g of whole) delete scope[g]
  return Object.keys(scope).length > 0 ? scope : undefined
}

// ── The data of the analyses ──────────────────────────────────────────

/** A document read in part, as it is whole: limits are applied to it, never
 *  to what another limit left. */
export interface CaseCut {
  content: string
  selections: PlainTextSelection[]
  spoken: PlainTextSelection[]
  cells?: Cell[]
  /** Where the text read is, in the whole document. */
  stretches: Stretch[]
}

type Cell = NonNullable<AnalysisInitData['surveyCodableCells']>[string][number]

/** Cuts a text to some stretches, joined by line breaks so that the last word
 *  of one speech and the first of the next stay two words. */
function cutter(text: string, reached: Stretch[], known?: CodePoints): { text: string; stretches: Stretch[]; place: (s: PlainTextSelection) => PlainTextSelection | undefined } {
  if (reached.length === 0) return { text: '', stretches: [], place: () => undefined }
  const points = known ?? codePoints(text)
  const stretches = common(reached, [{ start: 0, end: points.length }])
  const at: number[] = []
  let next = 0
  for (const s of stretches) {
    at.push(next)
    next += s.end - s.start + 1
  }
  return {
    text: stretches.map((s) => points.slice(s.start, s.end)).join('\n'),
    stretches,
    // Run for every passage of every column of a grid: it makes nothing but
    // the passage it returns.
    place: (sel) => {
      const first = firstAfter(stretches, sel.startPosition)
      const head = stretches[first]
      if (!head || head.start >= sel.endPosition) return undefined
      let last = first
      while (last + 1 < stretches.length && stretches[last + 1].start < sel.endPosition) last++
      const from = Math.max(sel.startPosition, head.start)
      const to = Math.min(sel.endPosition, stretches[last].end)
      if (from >= to) return undefined
      const startPosition = at[first] + from - head.start
      const endPosition = at[last] + to - stretches[last].start
      // The place of a passage in a transcript is its text from here on: the
      // times of the lines are the whole transcript's.
      if (sel.timeRange === undefined) return { ...sel, startPosition, endPosition }
      const { timeRange: _time, ...rest } = sel
      return { ...rest, startPosition, endPosition }
    }
  }
}

function placed(list: PlainTextSelection[], place: (s: PlainTextSelection) => PlainTextSelection | undefined): PlainTextSelection[] {
  const out: PlainTextSelection[] = []
  for (const s of list) {
    const at = place(s)
    if (at) out.push(at)
  }
  return out
}

/** What is read again and again of one document as it is whole: a grid with a
 *  column per case cuts every document once for each column, and must not
 *  read through all its passages each time. */
interface DocIndex {
  content: string
  selections: PlainTextSelection[]
  spoken: PlainTextSelection[]
  points: CodePoints
  /** The places in `spoken` of each case's passages. */
  byCase: Map<string, number[]>
  /** The places in `selections`, by where they start, and how far the ones up to each reach. */
  order: number[]
  reach: number[]
}

const docIndexes = new WeakMap<object, Map<string, DocIndex>>()

function indexOf(key: object, guid: string, content: string, selections: PlainTextSelection[], spoken: PlainTextSelection[]): DocIndex {
  let known = docIndexes.get(key)
  if (!known) docIndexes.set(key, (known = new Map()))
  const found = known.get(guid)
  if (found && found.content === content && found.selections === selections && found.spoken === spoken) return found
  const byCase = new Map<string, number[]>()
  spoken.forEach((s, i) => {
    for (const c of s.codings) {
      const list = byCase.get(c.codeGuid)
      if (!list) byCase.set(c.codeGuid, [i])
      else if (list[list.length - 1] !== i) list.push(i)
    }
  })
  const order = selections.map((_, i) => i).sort((a, b) => selections[a].startPosition - selections[b].startPosition)
  let far = 0
  const reach = order.map((i) => (far = Math.max(far, selections[i].endPosition)))
  const index = { content, selections, spoken, points: codePoints(content), byCase, order, reach }
  known.set(guid, index)
  return index
}

/** The passages with some of their text in the stretches, in their own order. */
function passagesIn({ selections, order, reach }: DocIndex, stretches: Stretch[]): PlainTextSelection[] {
  const found: number[] = []
  for (const s of stretches) {
    for (let i = firstPast(reach, s.start); i < order.length; i++) {
      const sel = selections[order[i]]
      if (sel.startPosition >= s.end) break
      if (sel.endPosition > s.start) found.push(order[i])
    }
  }
  // One that runs over two stretches was found in both.
  const inOrder = Int32Array.from(found).sort()
  const out: PlainTextSelection[] = []
  for (let i = 0; i < inOrder.length; i++) if (i === 0 || inOrder[i] !== inOrder[i - 1]) out.push(selections[inOrder[i]])
  return out
}

/** The first of a list that only grows to be past a point. */
function firstPast(list: number[], point: number): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid] > point) hi = mid
    else lo = mid + 1
  }
  return lo
}

/**
 * `data` with the documents in `scope` cut to what the cases say in them:
 * their text, their coded passages and their size. Every count of the
 * analyses then follows, without knowing about cases.
 */
export function limitToCases(data: AnalysisInitData, scope: CaseScope | undefined): AnalysisInitData {
  if (!scope || Object.keys(scope).length === 0) return data
  const limits = bothScopes(data.caseLimits, scope)!
  const contents = { ...data.sourceContents }
  const selections = { ...data.sourceSelections }
  const caseSelections = { ...data.labiia?.caseSelections }
  const cells = data.surveyCodableCells ? { ...data.surveyCodableCells } : undefined
  const cuts = { ...data.caseCuts }
  const partial = new Set<string>()

  for (const guid of Object.keys(scope)) {
    const before = data.caseCuts?.[guid]
    const whole: Omit<CaseCut, 'stretches'> = before ?? {
      content: data.sourceContents[guid] ?? '', selections: data.sourceSelections[guid] ?? [],
      spoken: data.labiia?.caseSelections[guid] ?? [], cells: data.surveyCodableCells?.[guid]
    }
    const index = indexOf(data.sourceContents, guid, whole.content, whole.selections, whole.spoken)
    const limit = limits[guid]
    const heard = new Set(limit.cases)
    const theirs = [...new Set(limit.cases.flatMap((c) => index.byCase.get(c) ?? []))].sort((a, b) => a - b).map((i) => whole.spoken[i])
    // Where others speak matters only when what no one is marked in counts
    // too (see Reach.of); otherwise their passages need not be read.
    const unmarked = limit.owners?.length ? limit.owners.some((c) => heard.has(c)) : !!limit.rest
    const reach = Reach.of(unmarked ? whole.spoken : theirs, limit)
    if (reach.everywhere) continue
    const spoken = casePassages(theirs, (g) => heard.has(g))
    if (whole.cells) {
      const byCell = new Map<string, ReturnType<typeof cutter>>()
      const key = (c: { respondentId: string; questionId: string }): string => `${c.respondentId}\u0000${c.questionId}`
      cells![guid] = whole.cells.flatMap((c) => {
        const cut = cutter(c.text, reach.stretches(c))
        byCell.set(key(c), cut)
        return cut.stretches.length > 0 ? [{ ...c, text: cut.text }] : []
      })
      const place = (s: PlainTextSelection) => (s.surveyCell ? byCell.get(key(s.surveyCell))?.place(s) : undefined) ?? []
      selections[guid] = whole.selections.flatMap(place)
      caseSelections[guid] = spoken.flatMap(place)
      cuts[guid] = { ...whole, stretches: cutter(whole.content, reach.stretches(), index.points).stretches }
    } else {
      const text = cutter(whole.content, reach.stretches(), index.points)
      contents[guid] = text.text
      selections[guid] = placed(passagesIn(index, text.stretches), text.place)
      caseSelections[guid] = placed(spoken, text.place)
      partial.add(guid)
      cuts[guid] = { ...whole, stretches: text.stretches }
    }
  }
  return {
    ...data,
    caseLimits: limits,
    caseCuts: cuts,
    sourceContents: contents,
    sourceSelections: selections,
    ...(cells ? { surveyCodableCells: cells } : {}),
    ...(partial.size > 0 ? { sources: data.sources.map((s) => (partial.has(s.guid) && s.lineTimes ? { ...s, lineTimes: undefined } : s)) } : {}),
    ...(data.labiia ? { labiia: { ...data.labiia, caseSelections } } : {})
  }
}

/** How much of what the cases say in a document is coded with a code, 0 to
 *  100; undefined when the document is read whole, or is a survey (whose
 *  answers are measured one by one). */
export function codedShareOfSpeech(data: AnalysisInitData, sourceGuid: string, codeGuid: string): number | undefined {
  const cut = data.caseCuts?.[sourceGuid]
  if (!cut || cut.cells) return undefined
  const size = (list: Stretch[]): number => list.reduce((sum, s) => sum + s.end - s.start, 0)
  const total = size(cut.stretches)
  if (total === 0) return 0
  const coded = joined(cut.selections.flatMap((s) =>
    s.codings.some((c) => c.codeGuid === codeGuid) ? [{ start: s.startPosition, end: s.endPosition }] : []))
  return (size(common(coded, cut.stretches)) / total) * 100
}

// ── The results of a query ────────────────────────────────────────────

/** The results with any of their text said by the cases of the scope, and which part is theirs. */
export function resultsSaid(results: QueryResult[], scope: CaseScope | undefined, sources: Pick<TextSource, 'guid' | 'selections'>[], codes: Code[]): QueryResult[] {
  if (!scope || Object.keys(scope).length === 0) return results
  const families = systemFamilies(codes)
  const isCase = (guid: string): boolean => guid !== SYSTEM_ROOT_GUID.cases && families.get(guid) === 'cases'
  const reaches = new Map<string, Reach>()
  for (const s of sources) if (scope[s.guid]) reaches.set(s.guid, Reach.of(casePassages(s.selections, isCase), scope[s.guid]))
  return results.flatMap((r) => {
    const reach = reaches.get(r.sourceGuid)
    if (!reach) return [r]
    if (!reach.has(r)) return []
    const said = saidOf(r, reach)
    return [said ? { ...r, said } : r]
  })
}

/** The results that fall in a column of cases. */
export function resultsHeard<R extends Pick<PlainTextSelection, 'startPosition' | 'endPosition' | 'surveyCell'> & { sourceGuid: string }>(
  results: R[], sourceGuids: string[], scope: CaseScope, labiia: LabiiaAnalysisData | undefined
): R[] {
  const reaches = new Map(sourceGuids.map((g) => [g, scope[g] ? Reach.of(labiia?.caseSelections[g] ?? [], scope[g]) : Reach.EVERYWHERE]))
  return results.filter((r) => reaches.get(r.sourceGuid)?.has(r) ?? false)
}
