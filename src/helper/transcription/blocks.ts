/**
 * What is read at once: stretches of speech of at most MAX_BLOCK seconds,
 * always cut in a pause. The models get no more than that, because their
 * memory grows with the length and their accuracy falls on longer pieces.
 */
import { SPEECH_RATE } from '../../renderer/labiia/transcription/protocol'

export interface Span { start: number; end: number }

export const MAX_BLOCK = 20
/** Pauses up to this many seconds stay inside a block, so a hesitation doesn't cut a sentence. */
const JOIN_PAUSE = 1.2
/** Kept on each side of a block: the detector often cuts the first and last sounds. */
const MARGIN = 0.2
/** Someone who speaks without a pause is cut after at least this many seconds. */
const MIN_CUT = 8

/** How loud each tenth of a second is, in decibels. */
export function loudness(samples: Float32Array): number[] {
  const step = SPEECH_RATE / 10
  const out: number[] = []
  for (let at = 0; at + step <= samples.length; at += step) {
    let energy = 0
    for (let i = at; i < at + step; i++) energy += samples[i] * samples[i]
    out.push(10 * Math.log10(energy / step + 1e-10))
  }
  return out
}

/** Sound this many decibels below the usual speech of a recording is still taken for speech… */
const QUIETER = 12
/** …when it is at least this much above the recording's background. */
const ABOVE_BACKGROUND = 8
/** What the detector missed only counts when it is at least this share of what it found: less is a cough or a door. */
const MISSED_SHARE = 0.1

/**
 * Speech the detector passed over. In old or noisy recordings it can miss half
 * of what is said, and the researcher would never know; what is as loud as the
 * speech it did find is read too. `levels` is the loudness of each tenth of a second.
 */
export function missedSpeech(levels: number[], speech: Span[]): Span[] {
  const heard = new Array<boolean>(levels.length).fill(false)
  for (const s of speech) heard.fill(true, Math.floor(s.start * 10), Math.ceil(s.end * 10))
  const usual = levels.filter((_, i) => heard[i]).sort((a, b) => a - b)
  if (usual.length === 0) return []
  const all = [...levels].sort((a, b) => a - b)
  const loud = Math.max(usual[usual.length >> 1] - QUIETER, all[Math.floor(all.length / 20)] + ABOVE_BACKGROUND)
  const found: Span[] = []
  levels.forEach((level, i) => {
    if (heard[i] || level <= loud) return
    const last = found[found.length - 1]
    if (last && i / 10 - last.end <= 0.3) last.end = (i + 1) / 10
    else found.push({ start: i / 10, end: (i + 1) / 10 })
  })
  const missed = found.filter((s) => s.end - s.start >= 0.39)
  const share = missed.reduce((n, s) => n + s.end - s.start, 0) / (usual.length / 10)
  return share >= MISSED_SHARE ? missed : []
}

/** Cuts speech longer than a block at its quietest quarter of a second. `read` gives the samples between two moments. */
export function splitLong(span: Span, read: (start: number, end: number) => Float32Array): Span[] {
  const out: Span[] = []
  let { start } = span
  while (span.end - start > MAX_BLOCK) {
    const from = start + MIN_CUT
    const samples = read(from, start + MAX_BLOCK)
    const window = Math.round(0.25 * SPEECH_RATE)
    const step = Math.round(0.05 * SPEECH_RATE)
    let quietest = 0
    let least = Infinity
    for (let i = 0; i + window <= samples.length; i += step) {
      let energy = 0
      for (let j = i; j < i + window; j++) energy += samples[j] * samples[j]
      if (energy < least) { least = energy; quietest = i }
    }
    const cut = from + (quietest + window / 2) / SPEECH_RATE
    out.push({ start, end: cut })
    start = cut
  }
  out.push({ start, end: span.end })
  return out
}

/** Joins neighbouring speech into blocks, with a margin that never reaches into the next one. */
export function toBlocks(speech: Span[], duration: number): Span[] {
  const joined: Span[] = []
  for (const s of speech) {
    const last = joined[joined.length - 1]
    if (last && s.start - last.end <= JOIN_PAUSE && s.end - last.start <= MAX_BLOCK) last.end = s.end
    else joined.push({ ...s })
  }
  return joined.map((b, i) => {
    const before = i > 0 ? joined[i - 1].end : 0
    const after = i + 1 < joined.length ? joined[i + 1].start : duration
    return {
      start: Math.max(0, b.start - Math.min(MARGIN, Math.max(0, (b.start - before) / 2))),
      end: Math.min(duration, b.end + Math.min(MARGIN, Math.max(0, (after - b.end) / 2)))
    }
  })
}
