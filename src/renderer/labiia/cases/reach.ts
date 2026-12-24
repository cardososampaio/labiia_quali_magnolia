/**
 * Whose text is whose: where in a document some cases speak.
 *
 * A case has the passages marked as its own and the documents that are its
 * from beginning to end. In a document of one case, what is marked as
 * another's (whoever interviews) is that other's, not both's.
 *
 * Everything that reads only part of a document because of who speaks takes
 * the part from here, so a filter, a column, a percentage and the number
 * clicked in it all mean the same text.
 */
import type { PlainTextSelection } from '../../models/types'

/** Which of the text of one document counts. */
export interface CaseLimit {
  /** What these cases say. */
  cases: string[]
  /** And what belongs to no case: labels, and speech no one was given. */
  rest?: boolean
  /** The cases the document is of, from beginning to end. Kept here because
   *  a query runs apart from the window, with only the codings to go by. */
  owners?: string[]
}

/** The documents that count only in part, by guid. One not here counts whole. */
export type CaseScope = Record<string, CaseLimit>

export type CellRef = NonNullable<PlainTextSelection['surveyCell']>

/** The passages marked as some case's, each with only those codings. */
export function casePassages(selections: readonly PlainTextSelection[], isCase: (codeGuid: string) => boolean): PlainTextSelection[] {
  return selections.flatMap((sel) => {
    const codings = sel.codings.filter((c) => isCase(c.codeGuid))
    return codings.length === 0 ? [] : [codings.length === sel.codings.length ? sel : { ...sel, codings }]
  })
}

/** Code points, in the document or in the cell. `end` may be Infinity: to the end. */
export interface Stretch { start: number; end: number }

const WHOLE: Stretch[] = [{ start: 0, end: Infinity }]
const NONE: Stretch[] = []

export const cellKeyOf = (cell: CellRef | undefined): string => (cell ? `${cell.respondentId}\u0000${cell.questionId}` : '')

/** Joined where they touch or overlap, in order. Empty ones are dropped. */
export function joined(stretches: Iterable<Stretch>): Stretch[] {
  const out: Stretch[] = []
  for (const s of [...stretches].filter((x) => x.end > x.start).sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = out[out.length - 1]
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end)
    else out.push({ start: s.start, end: s.end })
  }
  return out
}

/** What two lists have in common. Both joined. */
export function common(a: Stretch[], b: Stretch[]): Stretch[] {
  const out: Stretch[] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const start = Math.max(a[i].start, b[j].start)
    const end = Math.min(a[i].end, b[j].end)
    if (start < end) out.push({ start, end })
    if (a[i].end < b[j].end) i++
    else j++
  }
  return out
}

/** Everything else. `a` joined. */
export function outside(a: Stretch[]): Stretch[] {
  const out: Stretch[] = []
  let from = 0
  for (const s of a) {
    if (s.start > from) out.push({ start: from, end: s.start })
    from = s.end
  }
  if (from < Infinity) out.push({ start: from, end: Infinity })
  return out
}

/** The first of a joined list that ends after a point. */
export function firstAfter(list: Stretch[], point: number): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].end > point) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** The parts of a passage inside a joined list. */
export function within(list: Stretch[], start: number, end: number): Stretch[] {
  const out: Stretch[] = []
  for (let i = firstAfter(list, start); i < list.length && list[i].start < end; i++) {
    const from = Math.max(start, list[i].start)
    const to = Math.min(end, list[i].end)
    if (from < to) out.push({ start: from, end: to })
  }
  return out
}

export function touches(list: Stretch[], start: number, end: number): boolean {
  const next = list[firstAfter(list, start)]
  return !!next && next.start < end
}

/** Where a limit reaches in a document. */
export class Reach {
  private constructor(private readonly byCell: ReadonlyMap<string, Stretch[]>, private readonly elsewhere: Stretch[]) {}

  static readonly EVERYWHERE = new Reach(new Map(), WHOLE)

  /** `spoken`: the document's passages with their codings of cases, and no other coding. */
  static of(spoken: readonly PlainTextSelection[], limit: CaseLimit): Reach {
    const chosen = new Set(limit.cases)
    const owners = limit.owners ?? []
    const own = new Map<string, Stretch[]>()
    const others = new Map<string, Stretch[]>()
    for (const s of spoken) {
      if (s.endPosition <= s.startPosition) continue
      const into = s.codings.some((c) => chosen.has(c.codeGuid)) ? own : others
      const key = cellKeyOf(s.surveyCell)
      const list = into.get(key)
      const stretch = { start: s.startPosition, end: s.endPosition }
      if (list) list.push(stretch)
      else into.set(key, [stretch])
    }
    // What no one is marked in is the owner's, when the document has one.
    const unmarked = owners.length > 0 ? owners.some((g) => chosen.has(g)) : !!limit.rest
    const byCell = new Map<string, Stretch[]>()
    for (const key of new Set([...own.keys(), ...others.keys()])) {
      const mine = joined(own.get(key) ?? NONE)
      byCell.set(key, unmarked ? joined([...mine, ...outside(joined(others.get(key) ?? NONE))]) : mine)
    }
    const partial = [...byCell.values()].some((list) => list.length !== 1 || list[0].start > 0 || list[0].end < Infinity)
    return unmarked && !partial ? Reach.EVERYWHERE : new Reach(byCell, unmarked ? WHOLE : NONE)
  }

  get everywhere(): boolean {
    return this === Reach.EVERYWHERE
  }

  /** In the text of the document, or in one answer of a survey; joined. */
  stretches(cell?: CellRef): Stretch[] {
    return this.byCell.get(cellKeyOf(cell)) ?? this.elsewhere
  }

  /** Whether a coded passage, or a result of a query, has any of its text here.
   *  A mark on an image or a page belongs to the document, not to a speech. */
  has(s: Pick<PlainTextSelection, 'startPosition' | 'endPosition' | 'surveyCell'>): boolean {
    return this.everywhere || touches(this.stretches(s.surveyCell), s.startPosition, s.endPosition)
  }
}
