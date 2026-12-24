/**
 * Units of context: the paragraphs or sentences of a document, in which
 * codes are seen together or apart. In a transcript each turn is a line, so
 * a paragraph is a turn. In a spreadsheet each open answer is divided on its
 * own, and a unit never spans two answers.
 */
import type { AnalysisInitData } from '../../models/types'
import { sentenceSpans } from '../../utils/sentences'

export type ContextKind = 'paragraph' | 'sentence'

export interface ContextUnit {
  id: string
  label: string
  /** Code points, in the document or in the cell. */
  start: number
  end: number
}

export type CellRef = { respondentId: string; questionId: string }

export const cellKey = (c: CellRef): string => `${c.respondentId}\u0000${c.questionId}`

/** Non-empty lines without the spaces around them, as code point
 *  [start, end) intervals, which is what selections count in. */
export function paragraphSpans(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  let cp = 0
  let at = 0
  const toCp = (utf16Index: number): number => {
    for (; at < utf16Index; at++) {
      const c = text.charCodeAt(at)
      if (c < 0xdc00 || c > 0xdfff) cp++
    }
    return cp
  }
  const push = (start: number, end: number): void => {
    while (start < end && /\s/.test(text[start])) start++
    while (end > start && /\s/.test(text[end - 1])) end--
    if (end > start) out.push({ start: toCp(start), end: toCp(end) })
  }
  let from = 0
  for (const m of text.matchAll(/\n+/g)) {
    push(from, m.index!)
    from = m.index! + m[0].length
  }
  push(from, text.length)
  return out
}

/** The units of a document's text, or of one of its cells. */
export function contextUnits(data: AnalysisInitData, sourceGuid: string, kind: ContextKind, cell?: CellRef & { text: string }): ContextUnit[] {
  const name = data.sources.find((s) => s.guid === sourceGuid)?.name ?? sourceGuid
  const spans = (kind === 'paragraph' ? paragraphSpans : sentenceSpans)(cell ? cell.text : data.sourceContents[sourceGuid] ?? '')
  const tag = kind === 'paragraph' ? 'p' : 's'
  const labels = data.surveyEntityLabels?.[sourceGuid]
  const id = cell ? `${sourceGuid}\u0000cell\u0000${cellKey(cell)}` : sourceGuid
  const label = cell
    ? `${name} · ${labels?.respondents[cell.respondentId] ?? cell.respondentId} · ${labels?.questions[cell.questionId] ?? cell.questionId}`
    : name
  return spans.map((span, i) => ({ id: `${id}\u0000${tag}\u0000${i}`, label: `${label} (#${i + 1})`, ...span }))
}
