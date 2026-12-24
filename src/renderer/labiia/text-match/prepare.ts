/**
 * The text a search reads when it isn't the document's own: composed (so a
 * decomposed "é" is the same as a typed one) or without accents, with the
 * way back to the document's positions.
 */

export interface Prepared {
  text: string
  /** Where a match starting at `i` in `text` starts in the original (UTF-16). */
  start(i: number): number
  /** Where a match ending (exclusive) at `i` in `text` ends in the original. */
  end(i: number): number
}

/** Accents of the Latin, Greek and Cyrillic alphabets (ñ and ç included).
 *  Marks that are part of a letter in other scripts stay. */
const ACCENTS = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff]+/g

export const composed = (s: string): string => s.normalize('NFC')
export const unaccented = (s: string): string => s.normalize('NFD').replace(ACCENTS, '').normalize('NFC')

/** A character with its combining marks: the unit that is transformed. ASCII
 *  letters on their own never change, so they are skipped. */
const CLUSTER = /[^\x00-\x7f]\p{M}*|[\x00-\x7f]\p{M}+/gu

const identity = (text: string): Prepared => ({ text, start: (i) => i, end: (i) => i })

export function prepareText(text: string, transform: (s: string) => string): Prepared {
  if (transform === composed && text === text.normalize('NFC')) return identity(text)
  const known = new Map<string, string>()
  const pieces: string[] = []
  // Each replaced stretch: [from, to) in the new text, [src, srcEnd) in the original.
  const from: number[] = []
  const to: number[] = []
  const src: number[] = []
  const srcEnd: number[] = []
  let copied = 0
  let length = 0
  for (const m of text.matchAll(CLUSTER)) {
    const cluster = m[0]
    let next = known.get(cluster)
    if (next === undefined) {
      next = transform(cluster)
      known.set(cluster, next)
    }
    if (next === cluster) continue
    const at = m.index!
    pieces.push(text.slice(copied, at), next)
    length += at - copied
    from.push(length)
    length += next.length
    to.push(length)
    src.push(at)
    copied = at + cluster.length
    srcEnd.push(copied)
  }
  if (from.length === 0) return identity(text)
  pieces.push(text.slice(copied))

  /** The last replaced stretch starting at or before `i`, or -1. */
  const before = (i: number): number => {
    let lo = 0
    let hi = from.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (from[mid] <= i) lo = mid + 1
      else hi = mid
    }
    return lo - 1
  }
  const start = (i: number): number => {
    const k = before(i)
    if (k < 0) return i
    return i < to[k] ? src[k] : srcEnd[k] + i - to[k]
  }
  return {
    text: pieces.join(''),
    start,
    end: (i) => {
      if (i <= 0) return 0
      const k = before(i - 1)
      if (k < 0) return i
      return i - 1 < to[k] ? srcEnd[k] : srcEnd[k] + i - to[k]
    }
  }
}
