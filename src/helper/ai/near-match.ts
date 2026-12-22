// The part of a file closest to a fragment the model tried to replace and did
// not find, so its next edit can copy the fragment as it really is. A failed
// edit otherwise sends the model to read the whole file again, or to rewrite
// it whole.

/** The longest suggestion sent back. */
export const MAX_SUGGESTION = 300
/** Below this similarity the closest part is not worth suggesting. */
const MIN_SIMILARITY = 0.35

const QUOTES: Record<string, string> = { '“': '"', '”': '"', '„': '"', '«': '"', '»': '"', '‘': "'", '’': "'", '‚': "'" }

/** The text with runs of spaces as one space and typographic quotes as plain
 *  ones, and for each character of the result its index in the original. */
export function normalized(text: string): { text: string; at: number[] } {
  let out = ''
  const at: number[] = []
  let space = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (/\s/.test(c)) {
      if (!space) {
        out += ' '
        at.push(i)
      }
      space = true
      continue
    }
    space = false
    out += QUOTES[c] ?? c
    at.push(i)
  }
  return { text: out, at }
}

function trigrams(text: string): Map<string, number> {
  const out = new Map<string, number>()
  const t = text.toLowerCase()
  for (let i = 0; i + 3 <= t.length; i++) {
    const g = t.slice(i, i + 3)
    out.set(g, (out.get(g) ?? 0) + 1)
  }
  return out
}

/** Dice similarity of two trigram multisets, from 0 to 1. */
function similarity(a: Map<string, number>, b: Map<string, number>): number {
  let shared = 0
  let total = 0
  for (const n of a.values()) total += n
  for (const n of b.values()) total += n
  for (const [g, n] of a) shared += Math.min(n, b.get(g) ?? 0)
  return total ? (2 * shared) / total : 0
}

const lineOf = (text: string, index: number): number => text.slice(0, index).split('\n').length

const clip = (text: string): string => (text.length <= MAX_SUGGESTION ? text : text.slice(0, MAX_SUGGESTION))

/**
 * The part of `text` closest to `fragment`, with the line it starts on: the
 * same words with other spaces or quotes when there is one, otherwise the
 * window of the fragment's length that shares the most trigrams with it.
 * Null when nothing is close enough.
 */
export function closestPart(text: string, fragment: string): { trecho: string; linha: number } | null {
  if (!fragment.trim() || !text) return null
  const t = normalized(text)
  const f = normalized(fragment).text.trim()
  if (f) {
    const hit = t.text.indexOf(f)
    if (hit >= 0) {
      const start = t.at[hit]!
      const end = t.at[hit + f.length - 1]! + 1
      return { trecho: clip(text.slice(start, end)), linha: lineOf(text, start) }
    }
  }
  const size = Math.min(fragment.length, text.length)
  if (size < 3) return null
  const want = trigrams(fragment)
  const step = Math.max(1, Math.floor(size / 5))
  let best = { score: 0, start: 0 }
  for (let start = 0; start + size <= text.length; start += step) {
    const score = similarity(want, trigrams(text.slice(start, start + size)))
    if (score > best.score) best = { score, start }
  }
  if (best.score < MIN_SIMILARITY) return null
  // The coarse step may start the window a little early or late: try every
  // start around it.
  const around = best.start
  for (let start = Math.max(0, around - step); start <= Math.min(text.length - size, around + step); start++) {
    const score = similarity(want, trigrams(text.slice(start, start + size)))
    if (score > best.score) best = { score, start }
  }
  // The start of the window that shares nothing with the fragment is not part
  // of the suggestion, so the line reported is the one the match is on. The end
  // stays: the fragment's last words may be the ones the model got wrong.
  const shares = (i: number) => want.has(text.slice(i, i + 3).toLowerCase())
  let from = best.start
  let to = best.start + size
  while (from < to - 3 && !shares(from)) from++
  to = Math.min(text.length, to + (from - best.start))
  while (to > from && /\s/.test(text[to - 1]!)) to--
  // A word cut in half is harder to copy than the whole word.
  const inWord = (i: number) => i > 0 && i < text.length && /\S/.test(text[i - 1]!) && /\S/.test(text[i]!)
  while (inWord(from)) from--
  while (inWord(to)) to++
  return { trecho: clip(text.slice(from, to)), linha: lineOf(text, from) }
}
