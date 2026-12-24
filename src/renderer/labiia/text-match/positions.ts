/**
 * Code point positions of a text, which selections count, against the
 * UTF-16 positions JavaScript reads it by. One index per text, so placing
 * thousands of matches in a long document takes one pass over it.
 */

export interface CodePoints {
  /** The text's length in code points. */
  length: number
  toUtf16(cp: number): number
  toCp(utf16: number): number
  /** As codepointSlice (utils/unicode). */
  slice(start: number, end: number): string
  /** As getContext (utils/unicode). */
  context(start: number, end: number, chars?: number): { before: string; after: string }
}

const SURROGATE = /[\uD800-\uDFFF]/

function build(text: string): CodePoints {
  // cp -> UTF-16, only for a text with characters outside the BMP: in any other the two are the same.
  let offsets: Uint32Array | null = null
  let length = text.length
  if (SURROGATE.test(text)) {
    const all = new Uint32Array(text.length + 1)
    let n = 0
    for (let i = 0; i < text.length; n++) {
      all[n] = i
      i += text.codePointAt(i)! > 0xffff ? 2 : 1
    }
    all[n] = text.length
    offsets = all.subarray(0, n + 1)
    length = n
  }
  const toUtf16 = (cp: number): number => {
    const at = Math.min(Math.max(cp, 0), length)
    return offsets ? offsets[at] : at
  }
  const toCp = (utf16: number): number => {
    if (!offsets) return utf16
    let lo = 0
    let hi = length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (offsets[mid] < utf16) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const slice = (start: number, end: number): string => text.slice(toUtf16(start), toUtf16(end))
  return {
    length,
    toUtf16,
    toCp,
    slice,
    context: (start, end, chars = 120) => ({
      before: slice(Math.max(0, start - chars), start),
      after: slice(end, Math.min(length, end + chars))
    })
  }
}

const cache = new Map<string, CodePoints>()

export function codePoints(text: string): CodePoints {
  // A short text (a survey answer) costs less to index again than to keep.
  if (text.length < 2000) return build(text)
  let found = cache.get(text)
  if (!found) {
    found = build(text)
    if (cache.size >= 4) cache.delete(cache.keys().next().value!)
    cache.set(text, found)
  }
  return found
}
