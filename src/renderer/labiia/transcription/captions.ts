/**
 * Captions from any transcript whose lines have times, the automatic ones and
 * those imported or typed: each line is shown while it is said, in pieces
 * that fit under a picture.
 */
export interface Caption {
  start: number
  end: number
  text: string
  /** The transcript's line it comes from. */
  line: number
}

/** Two lines of 42 characters, the usual size of a caption. */
const LONGEST = 84
/** Nobody speaks slower than this for long: a line followed by silence doesn't stay on the picture. */
const SLOWEST = 9
const LEAST_TIME = 1.2

/** Cuts a line in pieces that fit, after punctuation when there is any near the end. */
export function pieces(text: string, longest = LONGEST): string[] {
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > longest) {
    const head = rest.slice(0, longest + 1)
    const punctuation = Math.max(...['. ', '? ', '! ', '; ', ', ', ': '].map((p) => head.lastIndexOf(p))) + 1
    const space = head.lastIndexOf(' ')
    const cut = punctuation > longest / 2 ? punctuation : space > 0 ? space : longest
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}

export function toCaptions(content: string, lineTimes: Record<string, number> | undefined, duration = Infinity): Caption[] {
  if (!lineTimes) return []
  const lines = content.split('\n')
  const timed = Object.entries(lineTimes)
    .map(([line, start]) => ({ line: Number(line), start }))
    .filter(({ line, start }) => line < lines.length && start < duration && lines[line].trim())
    .sort((a, b) => a.start - b.start || a.line - b.line)
  return timed.flatMap(({ line, start }, i) => {
    const text = lines[line].trim()
    let after = i + 1
    while (after < timed.length && timed[after].start <= start) after++
    const next = timed[after]?.start ?? duration
    const end = Math.min(next, start + Math.max(LEAST_TIME, text.length / SLOWEST))
    const parts = pieces(text)
    const total = parts.reduce((n, p) => n + p.length, 0)
    let at = start
    return parts.map((part) => {
      const from = at
      at += ((end - start) * part.length) / total
      return { start: from, end: at, text: part, line }
    })
  })
}

/** The caption at a moment, or null between captions. */
export function captionAt(captions: readonly Caption[], time: number): Caption | null {
  let low = 0
  let high = captions.length - 1
  let found: Caption | null = null
  while (low <= high) {
    const middle = (low + high) >> 1
    if (captions[middle].start <= time) { found = captions[middle]; low = middle + 1 } else high = middle - 1
  }
  return found && time < found.end ? found : null
}

function clock(seconds: number, separator: string): string {
  const ms = Math.round(seconds * 1000)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)}${separator}${String(ms % 1000).padStart(3, '0')}`
}

/** On two lines when it doesn't fit in one. */
function twoLines(text: string): string {
  if (text.length <= LONGEST / 2) return text
  const middle = text.length / 2
  const before = text.lastIndexOf(' ', middle)
  const after = text.indexOf(' ', middle)
  const cut = before < 0 || (after >= 0 && after - middle < middle - before) ? after : before
  return cut < 0 ? text : `${text.slice(0, cut)}\n${text.slice(cut + 1)}`
}

export function toSrt(captions: readonly Caption[]): string {
  return captions.map((c, i) => `${i + 1}\n${clock(c.start, ',')} --> ${clock(c.end, ',')}\n${twoLines(c.text)}\n`).join('\n')
}

export function toVtt(captions: readonly Caption[]): string {
  const safe = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `WEBVTT\n\n${captions.map((c) => `${clock(c.start, '.')} --> ${clock(c.end, '.')}\n${safe(twoLines(c.text))}\n`).join('\n')}`
}
