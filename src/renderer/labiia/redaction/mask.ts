/**
 * What must not leave the project: the passages of the codes marked as
 * sensitive, and the terms of the project's list (names, places). This is
 * the only code that hides them, and whatever leaves the program goes
 * through it: exports, reports, what is sent to an AI service and what the
 * connector answers. On the researcher's own screen nothing is hidden, and
 * the project file keeps the whole text.
 *
 * It hides in two ways:
 * - for people, a sensitive passage becomes a mark of fixed width, which
 *   does not tell how much was there, and a term becomes its substitute;
 * - for an AI, every character becomes a block and lines stay lines, so that
 *   a quote of the hidden text still falls at its place in the document.
 */
import type { Code, PlainTextSelection } from '../../models/types'
import type { RedactionState } from '../state/model'
import { codePoints } from '../text-match/positions'
import { prepareText, unaccented } from '../text-match/prepare'
import { wordPatternSource } from '../text-match/wildcard'

export const MASK = '█████'
const BLOCK = '█'

export type MaskFor = 'people' | 'ai'

/** Where a text is from: a document, or an answer of a survey. */
export interface MaskPlace {
  sourceGuid: string
  cell?: { respondentId: string; questionId: string }
}

/** A hidden stretch, in code points. `text` is what people read in its place. */
export interface HiddenSpan {
  start: number
  end: number
  text: string
}

export interface MaskSource {
  guid: string
  /** All of the document's passages, with every coding. */
  selections: PlainTextSelection[]
}

export interface MaskInput {
  codes: Code[]
  sources: readonly MaskSource[]
  redaction: RedactionState
}

/** The codes whose passages are hidden: those marked, and their subcodes. */
export function sensitiveCodes(codes: readonly Code[], redaction: RedactionState): Set<string> {
  const marked = new Set(redaction.sensitiveCodeGuids)
  const out = new Set<string>()
  const walk = (list: readonly Code[], inside: boolean): void => {
    for (const c of list) {
      const hidden = inside || marked.has(c.guid)
      if (hidden) out.add(c.guid)
      walk(c.children ?? [], hidden)
    }
  }
  if (marked.size > 0) walk(codes, false)
  return out
}

/** A word broken at the end of a line: with a hyphen that belongs to the word
 *  ("Ana-⏎Maria") or one the line added ("Quinta-⏎nilha"), and soft hyphens. */
const ADDED_HYPHEN = /(?:[-\u2010\u2011]\s*\n\s*|\u00ad\s*)(?=\p{L})/gu
const OWN_HYPHEN = /(?<=[-\u2010\u2011])\s*\n\s*(?=\p{L})/gu
/** Markdown's marks, which a memo shown as written keeps inside a name. */
const MARKDOWN = /[*_~`]+|^[ \t]*>[ \t]?/gmu

/** `text` without the stretches `cut` matches, and where each position of the result was. */
function without(text: string, cut: RegExp): { text: string; at: (i: number) => number } | null {
  const pieces: string[] = []
  const starts = [0]
  const sources = [0]
  let from = 0
  let length = 0
  for (const m of text.matchAll(cut)) {
    pieces.push(text.slice(from, m.index))
    length += m.index! - from
    from = m.index! + m[0].length
    starts.push(length)
    sources.push(from)
  }
  if (from === 0) return null
  pieces.push(text.slice(from))
  return {
    text: pieces.join(''),
    at: (i) => {
      let k = starts.length - 1
      while (starts[k]! > i) k--
      return sources[k]! + (i - starts[k]!)
    }
  }
}

/** Each match of `re` in an unaccented text, also across a line break that
 *  splits a word and across Markdown's marks, with where it is in that text;
 *  once per stretch. */
export function eachMatch(re: RegExp, text: string, found: (match: string, start: number, end: number) => void): void {
  const seen = new Set<string>()
  const search = (searched: string, back: (i: number) => number): void => {
    re.lastIndex = 0
    for (let m = re.exec(searched); m; m = re.exec(searched)) {
      const start = back(m.index)
      const end = back(m.index + m[0].length - 1) + 1
      if (!seen.has(`${start} ${end}`)) {
        seen.add(`${start} ${end}`)
        found(m[0], start, end)
      }
      // From the next character, not from the end: "Ana Silva" and "Silva
      // Costa" may share a name.
      re.lastIndex = m.index + 1
    }
  }
  search(text, (i) => i)
  for (const cut of [ADDED_HYPHEN, OWN_HYPHEN, MARKDOWN]) {
    const rejoined = without(text, cut)
    if (rejoined) search(rejoined.text, rejoined.at)
  }
}

/** Finds the terms in a text whatever their case and accents, and across a
 *  line break, also one that splits a word: a name missed because a PDF broke
 *  the line would be exposed. */
function termFinder(terms: RedactionState['terms']): (text: string) => HiddenSpan[] {
  const key = (s: string): string => unaccented(s).toLowerCase().replace(/\s+/g, ' ').trim()
  const substitutes = new Map<string, string>()
  for (const t of terms) if (key(t.text)) substitutes.set(key(t.text), t.replacement.trim() || MASK)
  if (substitutes.size === 0) return () => []
  const longestFirst = [...substitutes.keys()].sort((a, b) => b.length - a.length)
  const re = new RegExp(longestFirst.map((t) => wordPatternSource(t, true)).join('|'), 'giu')
  return (text) => {
    const prepared = prepareText(text, unaccented)
    const at = codePoints(text)
    const out: HiddenSpan[] = []
    eachMatch(re, prepared.text, (match, start, end) => {
      out.push({ start: at.toCp(prepared.start(start)), end: at.toCp(prepared.end(end)), text: substitutes.get(key(match)) ?? MASK })
    })
    return out
  }
}

/** Stretches that touch become one. A sensitive passage hides the terms in it. */
function joined(spans: HiddenSpan[]): HiddenSpan[] {
  const out: HiddenSpan[] = []
  for (const s of spans.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = out[out.length - 1]
    if (last && s.start < last.end) {
      // A term inside a longer stretch adds nothing; two that only overlap say neither.
      const inside = s.end <= last.end && s.text !== MASK
      if (!inside && s.text !== last.text) last.text = MASK
      last.end = Math.max(last.end, s.end)
    } else out.push({ ...s })
  }
  return out
}

const cellKey = (p: MaskPlace): string => (p.cell ? `${p.sourceGuid}\n${p.cell.respondentId}\n${p.cell.questionId}` : p.sourceGuid)

export class Masker {
  /** False when the project hides nothing: every text comes back the same. */
  readonly active: boolean
  readonly sensitive: ReadonlySet<string>
  private readonly terms: (text: string) => HiddenSpan[]
  private readonly bySource = new Map<string, PlainTextSelection[]>()
  /** Of each document, its sensitive text passages by answer ('' for the
   *  document's own text): a survey asks for thousands of answers. */
  private readonly textMarks = new Map<string, Map<string, HiddenSpan[]>>()
  private readonly byPlace = new Map<string, HiddenSpan[]>()

  constructor(input: MaskInput) {
    this.sensitive = sensitiveCodes(input.codes, input.redaction)
    this.terms = termFinder(input.redaction.terms)
    this.active = this.sensitive.size > 0 || input.redaction.terms.some((t) => t.text.trim() !== '')
    if (this.sensitive.size === 0) return
    for (const s of input.sources) {
      const hidden = s.selections.filter((x) => x.codings.some((c) => this.sensitive.has(c.codeGuid)))
      if (hidden.length) this.bySource.set(s.guid, hidden)
    }
  }

  /** The sensitive marks of a document, of any kind: also those on a page,
   *  an image or a stretch of time, which have no text to replace. */
  hiddenSelections(sourceGuid: string): readonly PlainTextSelection[] {
    return this.bySource.get(sourceGuid) ?? []
  }

  /** The stretches of a document's (or an answer's) text that the sensitive codes mark. */
  ranges(place: MaskPlace): HiddenSpan[] {
    const known = this.byPlace.get(cellKey(place))
    if (known) return known
    const own = this.marksOf(place.sourceGuid).get(place.cell ? `${place.cell.respondentId}\n${place.cell.questionId}` : '')
    const out = joined((own ?? []).map((s) => ({ ...s })))
    this.byPlace.set(cellKey(place), out)
    return out
  }

  private marksOf(sourceGuid: string): Map<string, HiddenSpan[]> {
    let marks = this.textMarks.get(sourceGuid)
    if (marks) return marks
    marks = new Map()
    for (const s of this.hiddenSelections(sourceGuid)) {
      if (!(s.endPosition > s.startPosition)) continue
      const key = s.surveyCell ? `${s.surveyCell.respondentId}\n${s.surveyCell.questionId}` : ''
      const list = marks.get(key)
      const span = { start: s.startPosition, end: s.endPosition, text: MASK }
      if (list) list.push(span)
      else marks.set(key, [span])
    }
    this.textMarks.set(sourceGuid, marks)
    return marks
  }

  /** Whether a passage is sensitive, or partly so: its image, sound or page must not leave either. */
  hides(place: MaskPlace, start: number, end: number): boolean {
    return this.ranges(place).some((r) => r.start < end && r.end > start)
  }

  /** What is hidden in `text`, which starts at `start` in its document (or answer). */
  spans(place: MaskPlace, text: string, start = 0): HiddenSpan[] {
    if (!this.active) return []
    const length = codePoints(text).length
    const inside = this.ranges(place)
      .filter((r) => r.start < start + length && r.end > start)
      .map((r) => ({ start: Math.max(0, r.start - start), end: Math.min(length, r.end - start), text: MASK }))
    return joined([...inside, ...this.terms(text)])
  }

  /** `text`, which starts at `start` in its document (or answer), as it may leave the program. */
  text(place: MaskPlace, text: string, start: number, to: MaskFor): string {
    return this.active ? replaced(text, this.spans(place, text, start), to) : text
  }

  /** A text that is not in a document: a name, a memo, a description. Only the terms apply. */
  free(text: string, to: MaskFor): string {
    return this.active && text ? replaced(text, joined(this.terms(text)), to) : text
  }
}

function replaced(text: string, spans: HiddenSpan[], to: MaskFor): string {
  if (spans.length === 0) return text
  const at = codePoints(text)
  const out: string[] = []
  let from = 0
  for (const s of spans) {
    out.push(at.slice(from, s.start), to === 'people' ? s.text : at.slice(s.start, s.end).replace(/[^\r\n]/gu, BLOCK))
    from = s.end
  }
  out.push(at.slice(from, at.length))
  return out.join('')
}
