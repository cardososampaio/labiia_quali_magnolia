/**
 * The units of a content analysis: paragraphs of the documents' original
 * text, each classified on its own and proposed back at its own place.
 *
 * - Always the original text (`sourceContents`, or the survey's codable
 *   cells), never the cleaned text of the lexical analyses: the proposal
 *   goes back to that place in the document.
 * - `start`/`end` are Unicode code points of that text (of the cell, for a
 *   survey answer), like every coding of the project; JavaScript indices
 *   (UTF-16 units) are never used as positions.
 * - Text, transcripts and notes: a paragraph is a line, trimmed. Empty
 *   lines and lines holding only a speaker mark (`Entrevistador:`) are not
 *   units: they say nothing to classify. In a labelled conversation, neither
 *   are lines holding only labels and times, however they are written
 *   (`**P1:**`, `[00:01:23] Ana:`).
 * - A name alone above each speech, as Word's transcription writes it, is
 *   not a unit either (`speakerNames`).
 * - Word, RTF and ODT: the document's own paragraphs, read from where its
 *   lines sit on the page (`data.paragraphs`, document-paragraphs.ts).
 * - PDF: the extracted text has a line break per line of the page, so a
 *   paragraph is a block between blank lines. Where the page is loosely
 *   spaced, the extracted text has a blank line inside paragraphs too: a
 *   block that stops in the middle of a sentence goes on in the next one
 *   (`joinCutBlocks`). A PDF with no blank line has
 *   no paragraphs to find: the whole document is one unit, from its start
 *   to its end, and is listed in `wholeSources` so the screen can say that
 *   its proposal covers the whole text.
 * - Surveys: one unit per answer.
 * - Codes: only the paragraphs inside the passages coded with the chosen
 *   codes (a subcode's passages count with `includeSubcodes`); passages
 *   that overlap are joined first, so no text is classified twice.
 * - Units are numbered `U1`, `U2`, ... in the order of the chosen
 *   documents and, within a document, of their place.
 */
import type { AnalysisInitData } from '../../models/types'
import type { LexicalSource } from '../../components/Lexical/lexical-units'
import { expandCodes } from '../../components/Lexical/lexical-units'
import { sourceTypeFromFilename } from '../../utils/format-registry'
import { findSpeakers, type Stretch } from '../cases/detect'
import { speakerNames } from './document-paragraphs'

export interface Paragraph {
  unitId: string
  sourceGuid: string
  start: number
  end: number
  text: string
  surveyCell?: { respondentId: string; questionId: string }
  /** A PDF without blank lines, taken whole (it goes alone in its call). */
  whole?: true
  /** Where the text sent hides what is sensitive: [from, to) in code points of the unit. */
  hidden?: [number, number][]
}

type Source = AnalysisInitData['sources'][number]
type Kind = 'text' | 'pdf' | 'survey'

const utf8 = new TextEncoder()

/**
 * A short fingerprint of a unit's text (FNV-1a over its UTF-8 bytes, 8 hex
 * digits), kept with the unit's place. When the analysis is delivered, a
 * place whose text no longer has this fingerprint was edited since: a
 * coding there would land on other words, so it is not proposed.
 */
export function unitHash(text: string): string {
  let h = 0x811c9dc5
  for (const byte of utf8.encode(text)) {
    h ^= byte
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** Model calls per batch of units: three independent runs. */
export const AC_RUNS = 3
/** Units per model call. */
export const AC_BATCH = 20

const SPEAKER_ONLY = /^\s*[\p{L} .]{1,40}:\s*$/u
const SPACE = /\s/u

function kindOf(src: Source): Kind | null {
  switch (src.sourceType ?? sourceTypeFromFilename(src.name)) {
    case 'image':
      return null
    case 'survey':
      return 'survey'
    case 'pdf':
      return 'pdf'
    default:
      return 'text'
  }
}

/** Code point range [start, end). */
type Range = [number, number]

/** The lines of `cps[from, to)` without their breaks (`\r\n`, `\r` or `\n`). */
function lineRanges(cps: string[], from: number, to: number): Range[] {
  const lines: Range[] = []
  let start = from
  for (let i = from; i < to; i++) {
    const c = cps[i]
    if (c !== '\n' && c !== '\r') continue
    lines.push([start, i])
    if (c === '\r' && i + 1 < to && cps[i + 1] === '\n') i++
    start = i + 1
  }
  lines.push([start, to])
  return lines
}

function trim(cps: string[], [s, e]: Range): Range {
  while (s < e && SPACE.test(cps[s])) s++
  while (e > s && SPACE.test(cps[e - 1])) e--
  return [s, e]
}

function textOf(cps: string[], [s, e]: Range): string {
  return cps.slice(s, e).join('')
}

/** Whether a range is nothing but a conversation's labels and times. `marks` in order. */
function onlyMarks(cps: string[], [s, e]: Range, marks: readonly Stretch[]): boolean {
  let lo = 0
  let hi = marks.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (marks[mid].end > s) hi = mid
    else lo = mid + 1
  }
  for (let at = s; at < e; at++) {
    if (marks[lo] && at >= marks[lo].end) lo++
    if (!(marks[lo] && marks[lo].start <= at) && !SPACE.test(cps[at])) return false
  }
  return true
}

/** A trimmed range that holds something to classify. */
function keep(cps: string[], range: Range, marks: readonly Stretch[]): boolean {
  return range[1] > range[0] && !SPEAKER_ONLY.test(textOf(cps, range)) && !(marks.length > 0 && onlyMarks(cps, range, marks))
}

/** A numbered heading in one line. */
const NUMBERED_HEADING = /^\d{1,3}(?:\.\d{1,3})*\.?\s+\p{Lu}[^\r\n]*$/u
/** Longest unit made by joining blocks, in code points: a table without a full
 *  stop must not become one endless paragraph. */
const JOINED_MAX = 3000
/** The end of a sentence, or of the line that announces a list or a quotation. */
const SENTENCE_END = /[.!?…:;][\p{Pf}\p{Pe}"'*\d]*$/u
/** An item of a list, or a numbered heading. */
const LIST_ITEM = /^(?:[•▪●◦‣·*–—-]\s|\(?(?:\d{1,3}|[a-z]|[ivx]{1,4})\)|\d{1,3}(?:\.\d{1,3})*\.?\s+\p{Lu})/u

/** Shorter lines than this don't show where the margin of the page is. */
const FULL_LINE_MIN = 30

/** How long a full line of the page is: three lines in four are no longer. */
function fullLine(cps: string[]): number {
  const lengths = lineRanges(cps, 0, cps.length).map((l) => trim(cps, l)).map(([s, e]) => e - s).filter((n) => n > 0).sort((a, b) => a - b)
  return Math.max(FULL_LINE_MIN, lengths[Math.floor(lengths.length * 0.75)] ?? 0)
}

/**
 * Joins the blocks of a PDF that are pieces of one sentence. A block goes on
 * in the next when it does not end a sentence and its last line went (almost)
 * to the margin; half a line is enough when the next block starts in lower
 * case. Headings, list items and speeches start a unit of their own.
 */
function joinCutBlocks(cps: string[], blocks: Range[], marks: readonly Stretch[]): Range[] {
  if (blocks.length < 2) return blocks
  const full = fullLine(cps)
  const speech = new Set(marks.map((m) => m.start))
  const out: Range[] = []
  for (const block of blocks) {
    const last = out[out.length - 1]
    if (last && block[1] - last[0] <= JOINED_MAX && !speech.has(block[0])) {
      const line = textOf(cps, last).split(/[\r\n]+/).pop()!.trim()
      const next = textOf(cps, block)
      const length = [...line].length
      const heading = NUMBERED_HEADING.test(textOf(cps, last)) && /^\p{Lu}/u.test(next)
      if (!heading && !SENTENCE_END.test(line) && !LIST_ITEM.test(next) && length >= full * (/^\p{Ll}/u.test(next) ? 0.5 : 0.8)) {
        last[1] = block[1]
        continue
      }
    }
    out.push([block[0], block[1]])
  }
  return out
}

/** Paragraphs of `cps[from, to)`. `wholeIfNoBlank`: a PDF with no blank
 *  line between its lines gives back the whole range, untrimmed. */
function paragraphsOf(cps: string[], from: number, to: number, kind: Kind, wholeIfNoBlank: boolean, marks: readonly Stretch[] = []): { ranges: Range[]; whole: boolean } {
  // A survey answer is one paragraph, whatever lines it has.
  if (kind === 'survey') {
    const range = trim(cps, [from, to])
    return { ranges: range[1] > range[0] ? [range] : [], whole: false }
  }
  const lines = lineRanges(cps, from, to).map((l) => trim(cps, l))
  if (kind !== 'pdf') return { ranges: lines.filter((l) => keep(cps, l, marks)), whole: false }
  const blocks: Range[] = []
  let current: Range | null = null
  for (const line of lines) {
    if (line[1] === line[0]) {
      if (current) blocks.push(current)
      current = null
    } else if (current) current[1] = line[1]
    else current = [line[0], line[1]]
  }
  if (current) blocks.push(current)
  if (wholeIfNoBlank && blocks.length === 1) return { ranges: [[from, to]], whole: true }
  return { ranges: joinCutBlocks(cps, blocks, marks).filter((b) => keep(cps, b, marks)), whole: false }
}

interface Found {
  start: number
  end: number
  text: string
  surveyCell?: Paragraph['surveyCell']
  whole?: true
}

function documentParagraphs(data: AnalysisInitData, src: Source, kind: Kind): Found[] {
  if (kind === 'survey') {
    return (data.surveyCodableCells?.[src.guid] ?? []).flatMap((cell) => {
      const cps = [...cell.text]
      const surveyCell = { respondentId: cell.respondentId, questionId: cell.questionId }
      return paragraphsOf(cps, 0, cps.length, 'survey', false).ranges.map((r) => ({ start: r[0], end: r[1], text: textOf(cps, r), surveyCell }))
    })
  }
  const raw = data.sourceContents[src.guid] ?? ''
  const cps = [...raw]
  const marks = findSpeakers(raw)?.marks ?? []
  const known = data.paragraphs?.[src.guid]
  const { ranges, whole } = known ? { ranges: known.map((r) => trim(cps, r)).filter((r) => keep(cps, r, marks)), whole: false } : paragraphsOf(cps, 0, cps.length, kind, true, marks)
  const names = speakerNames(ranges.map((r) => textOf(cps, r)))
  return ranges.filter((_, i) => !names.has(i)).map((r) => ({ start: r[0], end: r[1], text: textOf(cps, r), ...(whole ? { whole: true as const } : {}) }))
}

/** Joins overlapping ranges. */
function merge(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out: Range[] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r[0] < last[1]) last[1] = Math.max(last[1], r[1])
    else out.push([r[0], r[1]])
  }
  return out
}

function codedParagraphs(data: AnalysisInitData, src: Source, kind: Kind, members: Set<string>): Found[] {
  const raw = data.sourceContents[src.guid] ?? ''
  const cells = data.surveyCodableCells?.[src.guid] ?? []
  // Ranges per text: the document (key '') or one survey cell.
  const byText = new Map<string, Range[]>()
  for (const sel of data.sourceSelections?.[src.guid] ?? []) {
    if (!sel.codings.some((c) => members.has(c.codeGuid))) continue
    if (sel.endPosition <= sel.startPosition) continue
    const key = sel.surveyCell ? `${sel.surveyCell.respondentId}\u0000${sel.surveyCell.questionId}` : ''
    byText.set(key, [...(byText.get(key) ?? []), [sel.startPosition, sel.endPosition]])
  }
  const found: Found[] = []
  const add = (text: string, ranges: Range[], k: Kind, surveyCell?: Paragraph['surveyCell'], marks?: Stretch[]): void => {
    const cps = [...text]
    for (const [s, e] of merge(ranges)) {
      const from = Math.max(0, s)
      const to = Math.min(cps.length, e)
      if (to <= from) continue
      for (const r of paragraphsOf(cps, from, to, k, false, marks).ranges) {
        found.push({ start: r[0], end: r[1], text: textOf(cps, r), ...(surveyCell ? { surveyCell } : {}) })
      }
    }
  }
  const documentRanges = byText.get('')
  const known = data.paragraphs?.[src.guid]
  if (documentRanges && known) {
    // The part of each paragraph that is coded.
    const cps = [...raw]
    const paragraphs = documentParagraphs(data, src, kind)
    for (const [s, e] of merge(documentRanges)) {
      for (const p of paragraphs) {
        const [start, end] = trim(cps, [Math.max(p.start, s), Math.min(p.end, e)])
        if (end > start) found.push({ start, end, text: textOf(cps, [start, end]) })
      }
    }
  } else if (documentRanges && kind !== 'survey') add(raw, documentRanges, kind, undefined, findSpeakers(raw)?.marks)
  if (kind === 'survey') {
    for (const cell of cells) {
      const ranges = byText.get(`${cell.respondentId}\u0000${cell.questionId}`)
      if (ranges) add(cell.text, ranges, 'survey', { respondentId: cell.respondentId, questionId: cell.questionId })
    }
  }
  return found
}

export function paragraphUnits(
  data: AnalysisInitData,
  source: LexicalSource,
  documents: string[],
  codes: string[],
  includeSubcodes: boolean
): { units: Paragraph[]; wholeSources: string[] } {
  const byGuid = new Map(data.sources.map((s) => [s.guid, s]))
  const members = source === 'codes' ? expandCodes(data, [...new Set(codes)], includeSubcodes) : new Set<string>()
  const units: Paragraph[] = []
  const wholeSources: string[] = []
  for (const guid of [...new Set(documents)]) {
    const src = byGuid.get(guid)
    if (!src) continue
    const kind = kindOf(src)
    if (!kind) continue
    const found = source === 'codes' ? codedParagraphs(data, src, kind, members) : documentParagraphs(data, src, kind)
    for (const f of found) {
      if (f.whole && !wholeSources.includes(src.guid)) wholeSources.push(src.guid)
      units.push({ unitId: `U${units.length + 1}`, sourceGuid: src.guid, ...f })
    }
  }
  return { units, wholeSources }
}

/** Whether a coding of `codeGuid` made in the project already overlaps the
 *  paragraph, even partly: such a paragraph is not proposed again. */
export function alreadyCoded(data: AnalysisInitData, p: Paragraph, codeGuid: string): boolean {
  return (data.sourceSelections?.[p.sourceGuid] ?? []).some((sel) => {
    const sameText = p.surveyCell
      ? sel.surveyCell?.respondentId === p.surveyCell.respondentId && sel.surveyCell?.questionId === p.surveyCell.questionId
      : !sel.surveyCell
    return sameText && sel.startPosition < p.end && sel.endPosition > p.start && sel.codings.some((c) => c.codeGuid === codeGuid)
  })
}

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/** The size of a run for the warning screen:
 *  - `calls`: `k` calls per batch of `AC_BATCH` units, and `k` per whole
 *    document, which goes alone in its call;
 *  - `proposals`: the number of units that may get a proposal (not scaled
 *    for multiple categories). */
export function estimateAc(units: Paragraph[], k = AC_RUNS): { words: number; calls: number; proposals: number } {
  const whole = units.filter((u) => u.whole).length
  return {
    words: units.reduce((n, u) => n + words(u.text), 0),
    calls: (Math.ceil((units.length - whole) / AC_BATCH) + whole) * k,
    proposals: units.length
  }
}
