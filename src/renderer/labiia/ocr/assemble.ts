/**
 * From the words Tesseract read to the text the person checks: words split
 * at the end of a line are joined, lines are joined into paragraphs, and the
 * words it was unsure of are marked, in the text and on the page.
 */
import type { OcrParagraphs, OcrWord } from './api'

/** Below this confidence a word is marked to be checked. */
export const DOUBTFUL = 75

export interface Mark {
  /** Positions in the text, as the text box counts them. */
  start: number
  end: number
  /** Where the word is on the image, as fractions of it: left, top, width, height. */
  boxes: [number, number, number, number][]
}

export interface Assembled {
  text: string
  marks: Mark[]
}

/** Prefixes written with their hyphen and never found as the first half of a word split by syllables. */
const HYPHENATED_PREFIXES = new Set(['pré', 'pós', 'pró', 'recém', 'além', 'aquém', 'vice', 'grã', 'grão'])

interface Piece {
  text: string
  words: OcrWord[]
}

/** The two halves of a word split at the end of a line, as one word; null when the line didn't split one. */
export function joinSplitWord(left: string, right: string): string | null {
  if (left.endsWith('\u00AD')) return left.slice(0, -1) + right
  // A range of figures keeps its hyphen.
  if (/\p{N}[-\u2010]$/u.test(left)) return /^\p{N}/u.test(right) ? left + right : null
  if (!/\p{L}[-\u2010]$/u.test(left)) return null
  // Portuguese writes the hyphen of a compound again on the next line.
  if (/^[-\u2010]\p{L}/u.test(right)) return left + right.slice(1)
  // A capital or a figure after the hyphen is a compound, not a split word.
  if (!/^\p{Ll}/u.test(right)) return /^[\p{Lu}\p{N}]/u.test(right) ? left + right : null
  const prefix = left.slice(0, -1).toLowerCase().replace(/^[^\p{L}]+/u, '')
  return HYPHENATED_PREFIXES.has(prefix) ? left + right : left.slice(0, -1) + right
}

function pieces(lines: OcrWord[][]): Piece[] {
  const out: Piece[] = []
  for (const line of lines) {
    let first = true
    for (const word of line) {
      const text = word.text.trim()
      if (!text) continue
      const last = out[out.length - 1]
      const joined = first && last ? joinSplitWord(last.text, text) : null
      if (joined !== null) {
        last.text = joined
        last.words.push(word)
      } else out.push({ text, words: [word] })
      first = false
    }
  }
  return out
}

/** A sentence's end, with the quotes or brackets that may close it. */
const SENTENCE_END = /[.!?…:;]["'”’»)\]]*$/u

const edges = (line: OcrWord[]) => ({
  left: Math.min(...line.map((w) => w.box[0])),
  top: Math.min(...line.map((w) => w.box[1])),
  right: Math.max(...line.map((w) => w.box[2])),
  bottom: Math.max(...line.map((w) => w.box[3]))
})

/**
 * Tesseract sometimes starts a paragraph in the middle of a sentence. Its
 * two paragraphs are one when the first ends in a full line without
 * punctuation, the second starts in lower case, and the space between them is
 * the space between lines.
 */
function continues(before: OcrWord[][], after: OcrWord[][]): boolean {
  const last = before[before.length - 1]
  const first = after[0]
  if (!last || !first) return false
  const end = last[last.length - 1].text.trim()
  const start = first[0].text.trim()
  // "a)" and "b." open an item of a list, not the rest of a sentence.
  if (SENTENCE_END.test(end) || !/^\p{Ll}(?![).])/u.test(start)) return false
  const a = edges(last)
  const b = edges(first)
  // From middle to middle: a line without tall letters is lower, not further away.
  const apart = (x: typeof a, y: typeof a): number => (y.top + y.bottom - x.top - x.bottom) / 2
  const lineHeight = Math.max(a.bottom - a.top, b.bottom - b.top)
  // The paragraph's own lines tell its spacing better than the height of letters.
  const spacing = before.length > 1 ? apart(edges(before[before.length - 2]), a) : 0
  if (b.top <= a.top || apart(a, b) > Math.max(1.8 * lineHeight, 1.3 * spacing)) return false
  const column = [...before, ...after].map(edges)
  const left = Math.min(...column.map((l) => l.left))
  const right = Math.max(...column.map((l) => l.right))
  return a.right - left >= 0.85 * (right - left) && b.left < a.right
}

function joinParagraphs(paragraphs: OcrParagraphs): OcrParagraphs {
  const out: OcrParagraphs = []
  for (const paragraph of paragraphs) {
    const lines = paragraph.map((line) => line.filter((w) => w.text.trim())).filter((line) => line.length > 0)
    if (lines.length === 0) continue
    const previous = out[out.length - 1]
    if (previous && continues(previous, lines)) previous.push(...lines)
    else out.push(lines)
  }
  return out
}

export function assemble(paragraphs: OcrParagraphs, width: number, height: number): Assembled {
  let text = ''
  const marks: Mark[] = []
  for (const paragraph of joinParagraphs(paragraphs)) {
    const words = pieces(paragraph)
    if (words.length === 0) continue
    if (text) text += '\n\n'
    words.forEach((piece, i) => {
      if (i > 0) text += ' '
      if (piece.words.some((w) => w.confidence < DOUBTFUL)) {
        marks.push({
          start: text.length,
          end: text.length + piece.text.length,
          boxes: piece.words.map(({ box: [x0, y0, x1, y1] }) => [x0 / width, y0 / height, (x1 - x0) / width, (y1 - y0) / height])
        })
      }
      text += piece.text
    })
  }
  return { text, marks }
}

/**
 * The marks after the text was edited: those before the change stay, those
 * after it move with it, and a marked word that was touched has been looked
 * at and loses its mark.
 */
export function shiftMarks(marks: Mark[], before: string, after: string): Mark[] {
  const limit = Math.min(before.length, after.length)
  let head = 0
  while (head < limit && before[head] === after[head]) head++
  let tail = 0
  while (tail < limit - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  const changedEnd = before.length - tail
  const delta = after.length - before.length
  return marks.flatMap((m) =>
    m.end <= head ? [m] : m.start >= changedEnd ? [{ ...m, start: m.start + delta, end: m.end + delta }] : [])
}

/** "1-3, 5" as page numbers in order; null when it isn't a list of pages of the document. */
export function parsePages(spec: string, count: number): number[] | null {
  const pages = new Set<number>()
  for (const part of spec.split(/[,;]/)) {
    if (!part.trim()) continue
    const match = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(part)
    if (!match) return null
    const from = Number(match[1])
    const to = match[2] ? Number(match[2]) : from
    if (from < 1 || to < from || to > count) return null
    for (let p = from; p <= to; p++) pages.add(p)
  }
  return pages.size > 0 ? [...pages].sort((a, b) => a - b) : null
}
