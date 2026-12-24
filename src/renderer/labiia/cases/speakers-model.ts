/**
 * The choices of the speakers dialog: one row for each speaker, and what
 * applying them would do.
 */
import { timeRangeOfSpan, lineStartOffsets } from '../../components/DocumentViewer/video-time-utils'
import type { CaseRole } from '../state/model'
import { codePoints } from '../text-match/positions'
import type { FoundSpeaker } from './detect'
import { caseForLabel, nameKey, type ProjectCase, type SpeakerChoice } from './edit'

export type Target = { kind: 'new' } | { kind: 'case'; guid: string } | { kind: 'ignore' }

export interface SpeakerRow {
  speaker: FoundSpeaker
  role: CaseRole
  target: Target
  /** The new case's name. */
  name: string
}

/** A speaker a case is already known by is suggested as that case, with its role. */
export function startingRows(speakers: readonly FoundSpeaker[], cases: readonly ProjectCase[]): SpeakerRow[] {
  return speakers.map((speaker) => {
    const known = caseForLabel(speaker.label, cases)
    return known
      ? { speaker, role: known.role, target: { kind: 'case', guid: known.codeGuid }, name: speaker.label }
      : { speaker, role: speaker.role, target: { kind: 'new' }, name: speaker.label }
  })
}

/** The case already in the project that a row goes to: chosen, or of the name typed. */
export function existingCase(row: SpeakerRow, cases: readonly ProjectCase[]): ProjectCase | undefined {
  if (row.target.kind === 'case') {
    const { guid } = row.target
    return cases.find((c) => c.codeGuid === guid)
  }
  return row.target.kind === 'new' && row.name.trim() ? caseForLabel(row.name, cases) : undefined
}

export interface SpeakersPlan {
  choices: SpeakerChoice[]
  newCases: number
  turns: number
  /** A new case without a name: nothing can be applied yet. */
  unnamed: boolean
  /** Cases that several speakers go to. */
  together: { name: string; labels: string[] }[]
}

export function planSpeakers(rows: readonly SpeakerRow[], cases: readonly ProjectCase[]): SpeakersPlan {
  const byCase = new Map<string, { name: string; labels: string[]; role: CaseRole; to: SpeakerChoice['to'] }>()
  const choices: SpeakerChoice[] = []
  let newCases = 0
  let turns = 0
  let unnamed = false
  for (const row of rows) {
    if (row.target.kind === 'ignore') continue
    const existing = existingCase(row, cases)
    const name = existing?.name ?? row.name.trim()
    if (!name) {
      unnamed = true
      continue
    }
    const key = existing ? `case ${existing.codeGuid}` : `new ${nameKey(name)}`
    let of = byCase.get(key)
    if (!of) {
      // One case, one role: the first speaker's.
      byCase.set(key, (of = { name, labels: [], role: row.role, to: existing ? { codeGuid: existing.codeGuid } : { name } }))
      if (!existing) newCases++
    }
    of.labels.push(row.speaker.label)
    turns += row.speaker.turns.length
    choices.push({ label: row.speaker.label, to: of.to, role: of.role, turns: row.speaker.turns })
  }
  const together = [...byCase.values()].filter((c) => c.labels.length > 1).map(({ name, labels }) => ({ name, labels }))
  return { choices, newCases, turns, unnamed, together }
}

/** The beginning of a speaker's first speech, on one line. */
export function sampleOf(content: string, speaker: FoundSpeaker, length = 120): string {
  const first = speaker.turns[0]
  if (!first) return ''
  const text = codePoints(content).slice(first.start, Math.min(first.end, first.start + length)).replace(/\s+/g, ' ')
  return first.end - first.start > length ? `${text}…` : text
}

/** Where in a recording each speaker's first speech is, from the times of the
 *  transcript's lines. */
export function sampleTimes(content: string, speakers: readonly FoundSpeaker[], lineTimes: Record<string, number> | undefined): Record<string, { start: number; end: number }> {
  if (!lineTimes || Object.keys(lineTimes).length === 0) return {}
  const offsets = lineStartOffsets(content)
  return Object.fromEntries(speakers.flatMap((s) => {
    const first = s.turns[0]
    const range = first && timeRangeOfSpan(offsets, first.start, first.end, lineTimes)
    return range ? [[s.label, { start: range.startTime, end: range.endTime }]] : []
  }))
}
