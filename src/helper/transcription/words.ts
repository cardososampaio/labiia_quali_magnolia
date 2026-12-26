/** The words a model read, each with its time in the recording. */
import type { SpokenWord } from '../../renderer/labiia/transcription/protocol'

export interface ModelResult {
  text: string
  tokens?: string[]
  /** Second each token starts at, from the start of the block. */
  timestamps?: number[]
  durations?: number[]
}

/** No sound of speech lasts longer than this: past it, the word has ended and a pause has begun. */
const LONGEST_TOKEN = 0.4

const joinsPrevious = (token: string): boolean => !/^[\s▁]/.test(token)

/** Words timed by their length, for a model that doesn't say when it heard each one. */
function spread(text: string, start: number, end: number): SpokenWord[] {
  const words = text.split(/\s+/).filter(Boolean)
  const total = words.reduce((n, w) => n + w.length + 1, 0)
  let at = start
  return words.map((word) => {
    const from = at
    at += ((end - start) * (word.length + 1)) / total
    return { text: word, start: from, end: at }
  })
}

export function toWords(result: ModelResult, start: number, end: number): SpokenWord[] {
  const { tokens = [], timestamps = [], durations = [] } = result
  const text = result.text.trim()
  if (!text) return []
  if (tokens.length === 0 || timestamps.length !== tokens.length) return spread(text, start, end)
  const words: SpokenWord[] = []
  // Some models give the space before a word as a piece of its own.
  let apart = true
  tokens.forEach((token, i) => {
    const from = start + timestamps[i]
    const said = durations.length === tokens.length ? durations[i] : LONGEST_TOKEN
    const next = i + 1 < tokens.length ? start + timestamps[i + 1] : end
    const to = Math.min(end, Math.max(from + 0.02, Math.min(next, from + Math.max(0.08, Math.min(said, LONGEST_TOKEN)))))
    const piece = token.replace(/[\s▁]+/g, '')
    const last = words[words.length - 1]
    if (last && !apart && joinsPrevious(token)) {
      last.text += piece
      // A full stop is heard in the pause after the word, not in the word.
      if (!/^\p{P}+$/u.test(piece)) last.end = to
    } else if (piece) words.push({ text: piece, start: from, end: to })
    apart = !piece
  })
  // The pieces must say what the model says it read; if not, its text wins.
  const same = words.map((w) => w.text).join(' ') === text.split(/\s+/).join(' ')
  return same ? words : spread(text, start, end)
}
