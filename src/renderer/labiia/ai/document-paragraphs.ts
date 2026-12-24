/**
 * The paragraphs of a Word, RTF or ODT document, for the analyses that work
 * paragraph by paragraph.
 *
 * These documents are kept as a PDF the program typesets itself
 * (crates/magnolia-core/src/convert/typeset.rs), whose text has a break per
 * line of the page and none between paragraphs. Where each line sits is in
 * the text layer attached to that PDF, so the paragraphs are read from it:
 * - lines one line height apart are of one paragraph; any other distance (a
 *   paragraph's, a title's, another table cell) starts a new one;
 * - a line that ends well before the margin, with room for the next word,
 *   was broken by whoever wrote it, and the next one starts a paragraph;
 * - a paragraph goes on to the next page only when its last line is full, or
 *   nearly, with the sentence left open.
 *
 * Positions are code points of the document's text. A layer whose text is not
 * the project's gives nothing: a paragraph is never placed by guess. A PDF
 * the person imported has no such layer and stays as it was.
 */
import type { AnalysisInitData } from '../../models/types'
import { base64ToBytes } from '../../platform/pdf-text'
import { useDocumentStore } from '../../stores/document-store'
import { embeddedTextLayer } from '../../utils/pdf-page-text'
import { loadPdfjs, pdfParams } from '../../utils/pdfjs'

export type TextLayer = NonNullable<Awaited<ReturnType<typeof embeddedTextLayer>>>
/** Code point range [start, end). */
export type ParagraphRange = [number, number]

// The page as typeset.rs sets it, in points: Letter width, 0.4 in margins.
const LEFT = 28.8
const RIGHT = 612 - 28.8
/** Baseline to baseline within a paragraph, in the text's size: 0.8 em
 *  between lines plus the height of a capital, which varies by font. */
const LINE_STEP = [1.43, 1.58] as const

interface Line {
  page: number
  start: number
  end: number
  left: number
  right: number
  y: number
  size: number
  text: string
  rtl: boolean
}

function linesOf(layer: TextLayer): { lines: Line[]; text: string } {
  const lines: Line[] = []
  const pages: string[] = []
  let at = 0
  layer.pages.forEach((page, p) => {
    let text = ''
    let line: Line | null = null
    for (const item of page.items) {
      const length = Array.from(item.s).length
      if (!line) line = { page: p, start: at, end: at, left: item.x, right: item.x, y: item.y, size: 0, text: '', rtl: item.d === 'rtl' }
      line.left = Math.min(line.left, item.x)
      line.right = Math.max(line.right, item.x + item.w)
      if (item.h > line.size) {
        line.size = item.h
        line.y = item.y
      }
      line.text += item.s
      at += length
      line.end = at
      text += item.s
      if (item.e) {
        lines.push(line)
        line = null
        text += '\n'
        at++
      }
    }
    if (line) lines.push(line)
    pages.push(text)
    at++
  })
  return { lines, text: pages.join('\n') }
}

/** Room left on `line` once the first word of `next` were written there, in letters. */
function roomFor(line: Line, next: Line): number {
  const letter = (next.right - next.left) / Math.max(1, next.text.length)
  const word = next.text.trim().split(/\s/)[0]?.length ?? 0
  const free = line.rtl ? line.left - LEFT : RIGHT - line.right
  return free / Math.max(1, letter) - word
}

function continues(line: Line, next: Line): boolean {
  if (Math.abs(line.size - next.size) > 0.1) return false
  const room = roomFor(line, next)
  // The room is an estimate: a sentence left open that goes on in lower case settles it.
  if (line.page !== next.page) return room < 1 || (room < 8 && /^\s*\p{Ll}/u.test(next.text) && !/[.?!…:]\s*$/.test(line.text))
  const step = (line.y - next.y) / line.size
  if (step < LINE_STEP[0] || step > LINE_STEP[1]) return false
  // Table cells and centred lines start after the margin and end where they
  // must, not at the page's edge.
  const atMargin = line.rtl ? Math.abs(line.right - RIGHT) < 1 : Math.abs(line.left - LEFT) < 1
  return !(atMargin && room > 4)
}

/** The paragraphs a text layer shows in `content`, or null when it is not that text's layer. */
export function layerParagraphs(layer: TextLayer, content: string): ParagraphRange[] | null {
  const { lines, text } = linesOf(layer)
  if (text !== content) return null
  const out: ParagraphRange[] = []
  lines.forEach((line, i) => {
    if (i > 0 && continues(lines[i - 1], line)) out[out.length - 1][1] = line.end
    else out.push([line.start, line.end])
  })
  return out
}

/** Read once per document and text: opening a PDF takes a moment. */
const read = new Map<string, { content: string; ranges: ParagraphRange[] | null }>()

async function readParagraphs(guid: string, content: string): Promise<ParagraphRange[] | null> {
  const format = useDocumentStore.getState().sources.find((s) => s.guid === guid)?.formatData
  if (!format?.pdfFilePath && !format?.pdfBase64) return null
  const bytes = format.pdfFilePath ? await window.api.readPdfFile(format.pdfFilePath) : base64ToBytes(format.pdfBase64!)
  if (!bytes) return null
  const pdfjs = await loadPdfjs()
  const doc = await pdfjs.getDocument(pdfParams(bytes)).promise
  try {
    const layer = await embeddedTextLayer(doc)
    return layer && layerParagraphs(layer, content)
  } finally {
    void doc.destroy()
  }
}

/** The project's data with the paragraphs of `documents` that a text layer
 *  gives. A document that cannot be read keeps the rule for its kind. */
export async function withParagraphs(data: AnalysisInitData, documents: readonly string[]): Promise<AnalysisInitData> {
  const paragraphs: Record<string, ParagraphRange[]> = {}
  for (const guid of documents) {
    if (data.sources.find((s) => s.guid === guid)?.sourceType !== 'pdf') continue
    const content = data.sourceContents[guid] ?? ''
    let known = read.get(guid)
    if (known?.content !== content) {
      known = { content, ranges: await readParagraphs(guid, content).catch(() => null) }
      read.set(guid, known)
    }
    if (known.ranges) paragraphs[guid] = known.ranges
  }
  return Object.keys(paragraphs).length ? { ...data, paragraphs } : data
}

const NAME_PART = /^(?:[\p{Lu}\p{Lt}][\p{L}\p{M}.'’]*|d[aeo]s?|del|la|e|y|\p{N}+|[-–—])$/u
const TIMES = /[[(]?\b\d{1,2}:\d{2}(?::\d{2})?\b[\])]?/g

/** The line without the time a transcription program writes beside a name. */
const nameOf = (text: string): string => text.replace(TIMES, ' ').replace(/\s+/g, ' ').trim()

const withoutNumber = (name: string): string => name.replace(/\p{N}+/gu, '#')

const looksLikeName = (name: string): boolean => name.length > 0 && name.length <= 60 && name.split(' ').every((part) => NAME_PART.test(part))

/**
 * The names of who speaks, written alone in a paragraph above each speech
 * (`Palestrante 1`, `Ana Souza`), as Word's transcription does: they say
 * nothing to classify. Only in a conversation: at least two names, each
 * three times or more, and none of them the usual answer to another (`Sim`).
 * Someone numbered like them (`Palestrante 3`) counts even speaking once.
 * Returns which of `texts`, a document's paragraphs in order, are such names.
 */
export function speakerNames(texts: readonly string[]): Set<number> {
  const places = new Map<string, number[]>()
  texts.forEach((text, i) => {
    const name = nameOf(text)
    if (looksLikeName(name)) places.set(name, [...(places.get(name) ?? []), i])
  })
  const found = new Set<number>()
  let names = 0
  const numbered = new Set<string>()
  for (const [name, at] of [...places].filter(([, a]) => a.length >= 3).sort((a, b) => b[1].length - a[1].length)) {
    if (at.filter((i) => found.has(i - 1)).length * 2 >= at.length) continue
    for (const i of at) found.add(i)
    if (/\p{N}/u.test(name)) numbered.add(withoutNumber(name))
    names++
  }
  if (names < 2) return new Set()
  for (const [name, at] of places) if (numbered.has(withoutNumber(name))) for (const i of at) found.add(i)
  return found
}
