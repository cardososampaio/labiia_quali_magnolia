/**
 * What concluding an edit of a document's text would do to everything that
 * points into it: coded passages (of codes, of cases' speech and of records'
 * evidence), saved quotes, memos on passages, the evidence kept by records and
 * relations, AI proposals and passage references, and cards of relationship
 * maps. Nothing is changed here, so the person can be told before it is.
 */
import type { Code, Memo, PlainTextSelection, Quote, TextSource } from '../../models/types'
import type { MapElement } from '../../components/Analysis/RelationshipMap/types'
import type { AiProposal } from '../../stores/ai-store'
import type { PassageRef } from '../../utils/ai/tools'
import type { CellCitation, EvidenceRef, ExtractionRecord, Link } from '../state/model'
import { systemFamilies } from '../system-codes'
import { compareTexts, type Span } from './diff'

export interface Change<T> { id: string; before: T; after: T }
export interface Place { startPosition: number; endPosition: number; snippet?: string }
export interface ProposalPlace { start: number; end: number; text: string }

export interface Impact {
  /** Passages of the research's codes that go, and whose words change. A case's
   *  speech and a record's evidence are told by their own lines. */
  lost: number
  altered: number
  codes: { name: string; lost: number; altered: number }[]
  /** Names of the cases whose speech is touched. */
  cases: string[]
  records: number
  links: number
  /** Passages cited in summaries of a matrix. */
  citations: number
  quotesLost: number
  quotesAltered: number
  /** Memos left without their passage (they stay, at the place). */
  memosLost: number
}

export interface EditPlan {
  content: string
  source: TextSource
  quotes: Quote[]
  memos: Change<Place>[]
  elements: Change<Place>[]
  proposals: Change<ProposalPlace>[]
  passages: Change<Span>[]
  records: ExtractionRecord[]
  links: Link[]
  citations: CellCitation[]
  impact: Impact
  added: number
  removed: number
  /** Something coded, quoted, noted or kept as evidence is lost or changed. */
  warn: boolean
}

export interface EditInput {
  source: TextSource
  before: string
  /** The text as the editor holds it. */
  edited: string
  codes: Code[]
  quotes: Quote[]
  memos: Memo[]
  records: ExtractionRecord[]
  links: Link[]
  citations: CellCitation[]
  proposals: readonly AiProposal[]
  passages: Readonly<Record<string, PassageRef>>
  elements: readonly MapElement[]
}

/** A passage of the document's own text (not an area of a page, nor an answer). */
const ofText = (s: { pdfRegion?: unknown; surveyCell?: unknown }): boolean => !s.pdfRegion && !s.surveyCell

/** Reads a text by code points without splitting it again at each passage. */
export function slicer(text: string): (start: number, end: number) => string {
  const points = Array.from(text)
  return (start, end) => points.slice(start, end).join('')
}

/** A passage named by its first words is renamed with them. */
function renamed(name: string | undefined, before: string, after: string): string | undefined {
  if (!name) return name
  if (name === before) return after
  const cut = name.endsWith('...') ? name.slice(0, -3) : name
  if (cut.length < 20 || !before.startsWith(cut)) return name
  const points = Array.from(after)
  const length = Array.from(cut).length
  return points.length <= length ? after : points.slice(0, length).join('') + (cut === name ? '' : '...')
}

/**
 * The evidence of records and relations of one document, moved with its text.
 * `now` gives the passage (by the old selection's guid) after the change, or
 * null when it went. Evidence whose words are gone keeps them, without a
 * place, so it is never read as whatever is there now.
 */
export function movedEvidence(
  e: EvidenceRef,
  map: (start: number, end: number) => Span | null,
  textAt: (start: number, end: number) => string
): EvidenceRef {
  if (e.surveyCell || e.start === undefined || e.end === undefined) return e
  const span = map(e.start, e.end)
  if (!span || span.end <= span.start) {
    const { start: _start, end: _end, ...rest } = e
    return rest
  }
  const text = textAt(span.start, span.end)
  return span.start === e.start && span.end === e.end && (e.text === undefined || e.text === text)
    ? e
    : { ...e, start: span.start, end: span.end, ...(e.text === undefined ? {} : { text }) }
}

export function planEdit(input: EditInput): EditPlan {
  const { source, before, codes } = input
  const guid = source.guid
  const { content, mapping } = compareTexts(before, input.edited)
  const oldAt = slicer(before)
  const newAt = slicer(content)
  const impact: Impact = { lost: 0, altered: 0, codes: [], cases: [], records: 0, links: 0, citations: 0, quotesLost: 0, quotesAltered: 0, memosLost: 0 }

  // ── Coded passages ──
  const families = systemFamilies(codes)
  const names = new Map<string, string>()
  const walk = (list: readonly Code[]): void => {
    for (const c of list) { names.set(c.guid, c.name); if (c.children?.length) walk(c.children) }
  }
  walk(codes)
  const perCode = new Map<string, { lost: number; altered: number }>()
  const cases = new Set<string>()
  const count = (s: PlainTextSelection, what: 'lost' | 'altered'): void => {
    let analytic = false
    for (const codeGuid of new Set(s.codings.map((c) => c.codeGuid))) {
      const family = families.get(codeGuid)
      if (family === 'cases') cases.add(names.get(codeGuid) ?? '')
      if (family) continue
      analytic = true
      const entry = perCode.get(codeGuid) ?? { lost: 0, altered: 0 }
      entry[what]++
      perCode.set(codeGuid, entry)
    }
    if (analytic) impact[what]++
  }
  /** The old passages of the document, by guid, with where they are now. */
  const moved = new Map<string, { old: PlainTextSelection; span: Span | null }>()
  const selections = source.selections.flatMap((s) => {
    if (!ofText(s)) return [s]
    const span = mapping.map(s.startPosition, s.endPosition)
    const kept = span && (span.end > span.start || s.endPosition === s.startPosition) ? span : null
    moved.set(s.guid, { old: s, span: kept })
    if (!kept) { count(s, 'lost'); return [] }
    const was = oldAt(s.startPosition, s.endPosition)
    const is = newAt(kept.start, kept.end)
    if (was !== is) count(s, 'altered')
    const name = was === is ? s.name : renamed(s.name, was, is)
    if (kept.start === s.startPosition && kept.end === s.endPosition && name === s.name) return [s]
    return [{ ...s, name, startPosition: kept.start, endPosition: kept.end }]
  })
  impact.codes = [...perCode].map(([codeGuid, n]) => ({ name: names.get(codeGuid) ?? '', ...n }))
    .sort((a, b) => b.lost + b.altered - a.lost - a.altered)
  impact.cases = [...cases]

  // ── Saved quotes ──
  let quotesChanged = false
  const quotes = input.quotes.flatMap((q) => {
    if (q.sourceGuid !== guid || !ofText(q)) return [q]
    const span = mapping.map(q.startPosition, q.endPosition)
    if (!span || span.end <= span.start) { impact.quotesLost++; quotesChanged = true; return [] }
    const was = oldAt(q.startPosition, q.endPosition)
    const is = newAt(span.start, span.end)
    if (was !== is) impact.quotesAltered++
    const text = q.text === was ? is : q.text
    if (span.start === q.startPosition && span.end === q.endPosition && text === q.text) return [q]
    quotesChanged = true
    return [{ ...q, startPosition: span.start, endPosition: span.end, text }]
  })

  // ── Memos on passages ──
  const memos: Change<Place>[] = []
  for (const m of input.memos) {
    if (m.type !== 'content' || m.sourceGuid !== guid || !ofText(m)) continue
    if (m.startPosition === undefined || m.endPosition === undefined) continue
    let span = mapping.map(m.startPosition, m.endPosition)
    if (!span || (span.end <= span.start && m.endPosition > m.startPosition)) {
      impact.memosLost++
      const at = span?.start ?? mapping.point(m.startPosition)
      span = { start: at, end: at }
    }
    if (span.start === m.startPosition && span.end === m.endPosition) continue
    memos.push({ id: m.guid, before: { startPosition: m.startPosition, endPosition: m.endPosition }, after: { startPosition: span.start, endPosition: span.end } })
  }

  // ── Evidence of records, relations and citations ──
  const evidence = (e: EvidenceRef): EvidenceRef => {
    if (e.sourceGuid !== guid || e.surveyCell) return e
    // The passage it was marked on says where it went; failing that, its own place.
    const own = moved.get(e.selectionGuid)
    return own && own.old.startPosition === e.start && own.old.endPosition === e.end
      ? movedEvidence(e, () => own.span, newAt)
      : movedEvidence(e, mapping.map, newAt)
  }
  const touches = (e: EvidenceRef): boolean => {
    if (e.sourceGuid !== guid || e.surveyCell || e.start === undefined || e.end === undefined) return false
    const span = mapping.map(e.start, e.end)
    return !span || oldAt(e.start, e.end) !== newAt(span.start, span.end)
  }
  let recordsChanged = false
  const records = input.records.map((r) => {
    const next = r.evidence.map(evidence)
    if (r.evidence.some(touches)) impact.records++
    if (next.every((e, i) => e === r.evidence[i])) return r
    recordsChanged = true
    return { ...r, evidence: next }
  })
  let linksChanged = false
  const links = input.links.map((l) => {
    if (!l.evidence) return l
    if (touches(l.evidence)) impact.links++
    const next = evidence(l.evidence)
    if (next === l.evidence) return l
    linksChanged = true
    return { ...l, evidence: next }
  })

  let citationsChanged = false
  const citations = input.citations.map((c) => {
    if (touches(c.evidence)) impact.citations++
    const next = evidence(c.evidence)
    if (next === c.evidence) return c
    citationsChanged = true
    return { ...c, evidence: next }
  })

  // ── AI proposals and the passages AI apps refer to ──
  const proposals: Change<ProposalPlace>[] = []
  for (const p of input.proposals) {
    const c = p.change
    if (c.type !== 'addCoding' || c.sourceGuid !== guid || c.surveyCell || oldAt(c.start, c.end) !== c.text) continue
    const span = mapping.map(c.start, c.end)
    if (!span || span.end <= span.start) continue
    const text = newAt(span.start, span.end)
    // One still to be reviewed is only moved: its words are what was proposed.
    if (p.status === 'pending' && text !== c.text) continue
    if (span.start === c.start && span.end === c.end && text === c.text) continue
    proposals.push({ id: p.id, before: { start: c.start, end: c.end, text: c.text }, after: { start: span.start, end: span.end, text } })
  }
  const passages: Change<Span>[] = []
  for (const [key, p] of Object.entries(input.passages)) {
    if (p.sourceGuid !== guid || p.surveyCell) continue
    const span = mapping.map(p.start, p.end)
    if (!span || (span.start === p.start && span.end === p.end)) continue
    passages.push({ id: key, before: { start: p.start, end: p.end }, after: span })
  }

  // ── Cards of relationship maps ──
  const elements = new Map<string, Change<Place>>()
  for (const el of input.elements) {
    if (el.sourceGuid !== guid || el.pdfRegion || el.questionId || el.startPosition == null || el.endPosition == null) continue
    const span = mapping.map(el.startPosition, el.endPosition)
    if (!span) continue
    const was = oldAt(el.startPosition, el.endPosition)
    const is = newAt(span.start, span.end)
    const snippet = el.snippet === was ? is : el.snippet
    if (span.start === el.startPosition && span.end === el.endPosition && snippet === el.snippet) continue
    elements.set(el.id, {
      id: el.id,
      before: { startPosition: el.startPosition, endPosition: el.endPosition, snippet: el.snippet },
      after: { startPosition: span.start, endPosition: span.end, snippet }
    })
  }

  // The rich version another program kept no longer says what the text says.
  const { richTextPath: _rich, plainTextContent: _plain, ...rest } = source
  return {
    content,
    source: { ...rest, selections },
    quotes: quotesChanged ? quotes : input.quotes,
    memos,
    elements: [...elements.values()],
    proposals,
    passages,
    records: recordsChanged ? records : input.records,
    links: linksChanged ? links : input.links,
    citations: citationsChanged ? citations : input.citations,
    impact,
    added: mapping.added,
    removed: mapping.removed,
    warn: impact.lost + impact.altered + impact.cases.length + impact.records + impact.links + impact.citations + impact.quotesLost + impact.quotesAltered + impact.memosLost > 0
  }
}
