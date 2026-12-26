/**
 * From the words read to a transcript: one sentence on each line, with the
 * time it starts at, and who speaks written where the speaker changes.
 */
import type { DetectedSpeaker } from '../../utils/transcript-speakers'
import type { SpeakerTurn, SpokenBlock, SpokenWord } from './protocol'

/** A line goes no further than this, so the text can follow the recording. */
const LONGEST_LINE = 12
/** Past this many seconds, a comma or a short pause is enough to end the line. */
const LONG_LINE = 7
/** A silence this long ends a line in any case. */
const PAUSE = 0.8
/** Without punctuation to go by, a shorter one does. */
const PAUSE_UNPUNCTUATED = 0.5
/** "Sim." and "É." stay with what follows them. */
const SHORTEST_LINE = 12
/** A change of voice is placed at the best pause this near to where it was heard. */
const SNAP = 0.8

export interface SpokenLine {
  start: number
  end: number
  /** Null when speakers weren't told apart. */
  speaker: number | null
  text: string
}

const endsSentence = (word: string): boolean => /[.?!…]["”»')\]]*$/.test(word)
const endsClause = (word: string): boolean => /[,;:–—]["”»')\]]*$/.test(word)

/** Who says each word. A change is moved to a pause or the end of a sentence near it: voices are told apart by the second, not by the word. */
export function speakersOfWords(words: readonly SpokenWord[], turns: readonly SpeakerTurn[]): (number | null)[] {
  if (turns.length === 0) return words.map(() => null)
  let at = 0
  const who = words.map((w) => {
    const middle = (w.start + w.end) / 2
    while (at + 1 < turns.length && turns[at + 1].start <= middle) at++
    // Between two turns, the nearer one.
    const next = turns[at + 1]
    return next && middle > turns[at].end && next.start - middle < middle - turns[at].end ? next.speaker : turns[at].speaker
  })
  const out = [...who]
  for (let i = 1; i < words.length; i++) {
    if (who[i] === who[i - 1]) continue
    const score = (k: number): number =>
      words[k].start - words[k - 1].end + (endsSentence(words[k - 1].text) ? 0.5 : endsClause(words[k - 1].text) ? 0.1 : 0)
    let best = i
    for (const step of [-1, 1]) {
      for (let k = i + step; k > 0 && k < words.length && Math.abs(words[k].start - words[i].start) <= SNAP; k += step) {
        // Never past another change of voice.
        if (step < 0 ? who[k] !== who[i - 1] : who[k - 1] !== who[i]) break
        if (score(k) > score(best) + 0.05) best = k
      }
    }
    for (let k = best; k < i; k++) out[k] = who[i]
    for (let k = i; k < best; k++) out[k] = who[i - 1]
  }
  return out
}

export function toLines(blocks: readonly SpokenBlock[], turns: readonly SpeakerTurn[]): SpokenLine[] {
  const words = blocks.flatMap((b) => b.words)
  if (words.length === 0) return []
  const who = speakersOfWords(words, turns)
  const punctuated = words.filter((w) => endsSentence(w.text)).length > words.length / 100
  const pause = punctuated ? PAUSE : PAUSE_UNPUNCTUATED
  const lines: SpokenLine[] = []
  let from = 0
  const close = (to: number): void => {
    lines.push({ start: words[from].start, end: words[to - 1].end, speaker: who[from], text: words.slice(from, to).map((w) => w.text).join(' ') })
    from = to
  }
  for (let i = 1; i < words.length; i++) {
    const last = words[i - 1]
    const silence = words[i].start - last.end
    const length = last.end - words[from].start
    const characters = words.slice(from, i).reduce((n, w) => n + w.text.length + 1, 0)
    if (who[i] !== who[i - 1]) close(i)
    else if (characters < SHORTEST_LINE && silence < 2) continue
    else if (endsSentence(last.text) || silence >= pause) close(i)
    else if (length >= LONG_LINE && (endsClause(last.text) || silence >= 0.3)) close(i)
    else if (words[i].end - words[from].start > LONGEST_LINE) close(i)
  }
  close(words.length)
  return lines
}

export interface Transcript {
  content: string
  lineTimes: Record<string, number>
  /** For the window that says whose case each speaker is; empty when speakers weren't told apart. */
  speakers: DetectedSpeaker[]
}

/** The transcript's text. `names` has what each voice is called; two voices with one name are one person. */
export function toTranscript(lines: readonly SpokenLine[], names: readonly string[]): Transcript {
  const speakers = new Map<string, DetectedSpeaker>()
  const lineTimes: Record<string, number> = {}
  const text: string[] = []
  let position = 0
  let previous: string | null = null
  lines.forEach((line, i) => {
    const name = line.speaker === null ? null : names[line.speaker]
    const written = name && name !== previous ? `${name}: ${line.text}` : line.text
    const length = [...written].length
    if (name) {
      let s = speakers.get(name)
      if (!s) speakers.set(name, (s = { id: name, segmentCount: 0, ranges: [], previewStart: line.start, previewEnd: line.end }))
      s.segmentCount++
      s.ranges.push({ startChar: position, endChar: position + length })
      if (line.end - line.start > s.previewEnd - s.previewStart) { s.previewStart = line.start; s.previewEnd = line.end }
    }
    lineTimes[String(i)] = Math.round(line.start * 1000) / 1000
    text.push(written)
    position += length + 1
    previous = name
  })
  return { content: text.join('\n'), lineTimes, speakers: [...speakers.values()] }
}
