/**
 * A passage limited to some cases is shown whole, as it was coded. When
 * others speak in it too, this tells their part from the rest, so that the
 * same passage, counted for two people, shows in each what is theirs.
 */
import type { QueryResult } from '../../models/types'
import type { Reach, Stretch } from './reach'
import { within } from './reach'

/** What the cases say of a result, when it isn't all of it. */
export function saidOf(r: Pick<QueryResult, 'startPosition' | 'endPosition' | 'surveyCell'>, reach: Reach): Stretch[] | undefined {
  if (reach.everywhere) return undefined
  const said = within(reach.stretches(r.surveyCell), r.startPosition, r.endPosition)
  const whole = said.length === 1 && said[0].start <= r.startPosition && said[0].end >= r.endPosition
  return said.length === 0 || whole ? undefined : said
}

export interface SaidPart { text: string; start: number; said: boolean }

/** The matched text in pieces, each said by the cases or not. */
export function saidParts(r: Pick<QueryResult, 'matchedText' | 'startPosition' | 'endPosition' | 'said'>): SaidPart[] {
  if (!r.said) return [{ text: r.matchedText, start: r.startPosition, said: true }]
  const chars = Array.from(r.matchedText)
  const parts: SaidPart[] = []
  let from = r.startPosition
  const until = (end: number, said: boolean): void => {
    if (end > from) parts.push({ text: chars.slice(from - r.startPosition, end - r.startPosition).join(''), start: from, said })
    from = Math.max(from, end)
  }
  for (const s of r.said) {
    until(s.start, false)
    until(s.end, true)
  }
  until(r.startPosition + chars.length, false)
  return parts
}
