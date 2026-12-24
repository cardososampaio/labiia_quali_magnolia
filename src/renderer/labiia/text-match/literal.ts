/**
 * Exact-text matching: the query engine's plain search, and the base of the
 * "ignore accents" variant of it.
 */
import { isWordBoundary, isWordEdge } from '../../utils/words'

/** The UTF-16 index of the next match of `needle` in `haystack` at or
 *  after `from`, or -1. Both are already case-folded as needed. With
 *  `wholeWord`, only an end of the needle that is part of a word needs a
 *  boundary beside it: ", trust" still matches in "teachers, trust". */
export function nextTextMatch(haystack: string, needle: string, wholeWord: boolean | undefined, from: number): number {
  const startsInWord = !isWordBoundary(needle[0])
  const endsInWord = !isWordBoundary(needle[needle.length - 1])
  let pos = from
  while (true) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1 || !wholeWord) return idx
    // A word edge: beside a space or punctuation, or a dictionary word
    // break in a script written without spaces (Chinese, Thai).
    if ((!startsInWord || isWordEdge(haystack, idx)) && (!endsInWord || isWordEdge(haystack, idx + needle.length))) return idx
    pos = idx + 1
  }
}

/** Lowercases one character for comparing without case. Final sigma is
 *  folded to σ, as Unicode case folding does, so "ΔΡΟΜΟΣ" and "δρομος"
 *  match however the word ends. */
export function foldChar(ch: string): string {
  const lower = ch.toLowerCase()
  return lower === 'ς' ? 'σ' : lower
}

/** `text` without case, and where each of its UTF-16 positions is in
 *  `text`. Folded a character at a time because a few letters change
 *  length when lowercased ("İ" becomes "i" and a combining dot), so a
 *  position in the folded text isn't the same position in the original:
 *  converting with the original's indices shifted every later match.
 *  `startAt[k]` is where the character holding folded unit k starts;
 *  `endAt[k]` is the original position for a match ending at folded k
 *  (the end of the character, when k falls inside one that grew). */
export function foldCase(text: string): { folded: string; startAt: ArrayLike<number>; endAt: ArrayLike<number> } {
  // Without "İ" no letter changes length, so the positions are the same and
  // the whole text can be lowercased at once, many times faster.
  if (!text.includes('\u0130')) {
    const same = new Int32Array(text.length + 1)
    for (let i = 0; i <= text.length; i++) same[i] = i
    return { folded: text.toLowerCase().replace(/ς/g, 'σ'), startAt: same, endAt: same }
  }
  let folded = ''
  const startAt: number[] = []
  const endAt: number[] = []
  let i = 0
  for (const ch of text) {
    const f = foldChar(ch)
    folded += f
    for (let k = 0; k < f.length; k++) {
      startAt.push(i)
      endAt.push(k === 0 ? i : i + ch.length)
    }
    i += ch.length
  }
  endAt.push(i)
  return { folded, startAt, endAt }
}
