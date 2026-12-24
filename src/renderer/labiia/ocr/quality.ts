/**
 * Whether a PDF's text is missing or was probably read badly, to offer text
 * recognition beside it in the list of documents.
 *
 * The rule is cheap and only looks at the text: fewer than a handful of
 * letters a page (a scanned page), or many characters that stand for nothing
 * (a font whose encoding can't be read). It is worked out once for each PDF.
 */
import type { SourceFormatData } from '../../models/types'

/** Below this many letters a page, the page has next to no text. */
export const LETTERS_PER_PAGE = 25
const INVALID_SHARE = 0.1
/** A long PDF is judged by its beginning. */
const SAMPLE = 100_000

export const letterCount = (text: string): number => text.replace(/\P{L}+/gu, '').length

export function textLooksPoor(content: string, pages: number): boolean {
  const sample = content.length > SAMPLE ? content.slice(0, SAMPLE) : content
  const share = content.length > SAMPLE ? SAMPLE / content.length : 1
  if (letterCount(sample) < LETTERS_PER_PAGE * Math.max(1, pages) * share) return true
  const visible = sample.replace(/\s+/g, '').length
  // Replacement characters, private-use glyphs and control characters.
  const invalid = sample.match(/[\uFFFD\uE000-\uF8FF\u0000-\u0008\u000E-\u001F]/g)?.length ?? 0
  return invalid > visible * INVALID_SHARE
}

const judged = new WeakMap<object, boolean>()

/** Keyed by the PDF's details, which stay the same object while it is coded. */
export function pdfLooksPoor(formatData: SourceFormatData | undefined, content: string | undefined): boolean {
  if (!formatData || content === undefined) return false
  let poor = judged.get(formatData)
  if (poor === undefined) {
    poor = textLooksPoor(content, (formatData as { pdfPageOffsets?: number[] }).pdfPageOffsets?.length ?? 1)
    judged.set(formatData, poor)
  }
  return poor
}
