/**
 * Dividing a code: the passages coded with it go to subcodes of it, chosen
 * passage by passage. A passage keeps its place, its author and its date;
 * only which code it has changes, and its other codes stay as they are. The
 * whole division is one operation: one Undo, however many passages.
 */
import type { Code, Coding, TextSource } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { generateGuid } from '../../utils/guid'
import { beginCodeIntent, endCodeIntent } from '../code-history-model'
import { editRefused, recordEvent } from '../state/edit'
import { hasCode } from './passages'

/** A column of the division: a subcode to be made, or one the code already has (`id` is then its guid). */
export interface SplitColumn {
  id: string
  name: string
  color: string
  existing?: boolean
}

export interface SplitPlan {
  codeGuid: string
  columns: SplitColumn[]
  /** Passage (selection guid) → the columns ticked for it. */
  marks: ReadonlyMap<string, ReadonlySet<string>>
  /** The subcode that takes what was not ticked; null leaves it in the code. */
  rest: { name: string; color: string } | null
  justification?: string
}

const NONE: ReadonlySet<string> = new Set()

/** The columns a passage goes to: those ticked, and the subcodes among them it already has. */
export function columnsOf(
  selection: { guid: string; codings: { codeGuid: string }[] },
  columns: readonly SplitColumn[],
  marks: SplitPlan['marks']
): ReadonlySet<string> {
  const ticked = marks.get(selection.guid) ?? NONE
  let out: Set<string> | undefined
  for (const column of columns) {
    if (column.existing && selection.codings.some((c) => c.codeGuid === column.id)) (out ??= new Set(ticked)).add(column.id)
  }
  return out ?? ticked
}

const key = (name: string): string => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

export type NameProblem = 'unnamed' | 'repeated' | 'rest'

/**
 * Why the subcodes can't be made with these names. A new column with no name
 * and nothing ticked is simply left out. The subcode for the rest may bear the
 * name of one the code has, or of a column: it is then that one.
 */
export function nameProblem(code: Code, plan: Pick<SplitPlan, 'columns' | 'marks' | 'rest'>): NameProblem | null {
  const taken = new Set(code.children.map((c) => key(c.name)))
  const used = new Set<string>()
  for (const ids of plan.marks.values()) for (const id of ids) used.add(id)
  for (const column of plan.columns) {
    if (column.existing) continue
    const name = key(column.name)
    if (!name) {
      if (used.has(column.id)) return 'unnamed'
      continue
    }
    if (taken.has(name)) return 'repeated'
    taken.add(name)
  }
  return plan.rest && !key(plan.rest.name) ? 'rest' : null
}

const addChildren = (codes: Code[], parentGuid: string, added: Code[]): Code[] =>
  codes.map((c) => (c.guid === parentGuid
    ? { ...c, children: [...c.children, ...added] }
    : c.children.length ? { ...c, children: addChildren(c.children, parentGuid, added) } : c))

export interface SplitDone {
  /** Passages that left the code. */
  moved: number
  /** Subcodes made. */
  created: number
}

export function applySplit(plan: SplitPlan): SplitDone | null {
  const code = useCodeStore.getState().findCode(plan.codeGuid)
  if (!code || nameProblem(code, plan) || editRefused()) return null

  const sources = useDocumentStore.getState().sources
  const goesTo = new Map<string, readonly string[]>() // selection guid → column ids, or REST
  const REST = 'rest'
  let restNeeded = false
  for (const source of sources) {
    for (const selection of source.selections) {
      if (!hasCode(selection, plan.codeGuid)) continue
      const ids = [...columnsOf(selection, plan.columns, plan.marks)]
      if (ids.length > 0) goesTo.set(selection.guid, ids)
      else if (plan.rest) {
        goesTo.set(selection.guid, [REST])
        restNeeded = true
      }
    }
  }

  // The subcodes: those ticked or named, and the one for the rest when something is left.
  const guidOf = new Map<string, string>()
  const added: Code[] = []
  const add = (name: string, color: string): string => {
    const guid = generateGuid()
    added.push({ guid, name: name.trim(), color, isCodable: true, children: [] })
    return guid
  }
  for (const column of plan.columns) {
    if (column.existing) {
      if (code.children.some((c) => c.guid === column.id)) guidOf.set(column.id, column.id)
    } else if (column.name.trim()) guidOf.set(column.id, add(column.name, column.color))
  }
  if (restNeeded) {
    const name = key(plan.rest!.name)
    const same = [...code.children, ...added].find((c) => key(c.name) === name)
    guidOf.set(REST, same?.guid ?? add(plan.rest!.name, plan.rest!.color))
  }
  if (goesTo.size === 0 && added.length === 0) return null

  let moved = 0
  const received = new Map<string, number>()
  const next = sources.map((source): TextSource => {
    let changed = false
    const selections = source.selections.map((selection) => {
      const ids = goesTo.get(selection.guid)
      if (!ids) return selection
      const targets = [...new Set(ids.flatMap((id) => guidOf.get(id) ?? []))]
      const own = selection.codings.find((c) => c.codeGuid === plan.codeGuid)
      if (!own || targets.length === 0) return selection
      const has = new Set(selection.codings.map((c) => c.codeGuid))
      // The coding becomes the first subcode's; a second subcode gets one of the same author and date.
      let kept: Coding | null = own
      const fresh: Coding[] = []
      for (const codeGuid of targets) {
        received.set(codeGuid, (received.get(codeGuid) ?? 0) + 1)
        if (has.has(codeGuid)) continue
        fresh.push(kept ? { ...kept, codeGuid } : { ...own, guid: generateGuid(), codeGuid })
        kept = null
      }
      moved++
      changed = true
      const codings: Coding[] = []
      for (const coding of selection.codings) {
        if (coding === own) codings.push(...fresh)
        else if (coding.codeGuid !== plan.codeGuid) codings.push(coding)
      }
      return { ...selection, codings }
    })
    return changed ? { ...source, selections } : source
  })

  const justification = plan.justification?.trim()
  if (added.length) {
    // The history of the codes says where the new ones came from.
    beginCodeIntent({ kind: 'split', fromGuid: code.guid, fromName: code.name, justification, passages: received })
    try {
      useCodeStore.setState((s) => ({ codes: addChildren(s.codes, code.guid, added) }))
    } finally {
      endCodeIntent()
    }
  }
  if (moved) useDocumentStore.setState({ sources: next })
  useProjectStore.getState().markDirty()
  recordEvent({
    scope: 'coding-batch', action: 'split', target: { guid: code.guid, name: code.name },
    counts: { passages: moved, codes: added.length }, ...(justification ? { justification } : {})
  })
  return { moved, created: added.length }
}
