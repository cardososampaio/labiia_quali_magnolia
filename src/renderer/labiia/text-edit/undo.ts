/**
 * What Undo needs to take an edit of a document's text back beyond the text,
 * the codings, the quotes and the records, which it already keeps: memos on
 * passages, AI proposals and map cards. These aren't part of Undo otherwise,
 * so only their places are recorded, per edit, and only the places the edit
 * itself set are put back: a memo's words, or a place something else has
 * moved since, are left as they are.
 */
import { create } from 'zustand'
import { useMemoStore } from '../../stores/memo-store'
import { useAiStore } from '../../stores/ai-store'
import { useProjectStore } from '../../stores/project-store'
import { useRelationshipMapStore } from '../../stores/relationship-map-store'
import type { MapElement, RelationshipMapConfig } from '../../components/Analysis/RelationshipMap/types'
import type { Memo } from '../../models/types'
import { compareTexts, asEdited, type Span } from './diff'
import type { Change, Place, ProposalPlace } from './plan'

export interface TextPatch {
  sourceGuid: string
  before: string
  after: string
  /** The memos there were: one written since is placed by the text itself. */
  memoIds: ReadonlySet<string>
  memos: Change<Place>[]
  elements: Change<Place>[]
  proposals: Change<ProposalPlace>[]
  passages: Change<Span>[]
}

/** The edits whose effect is in the project now. */
export const useTextEdits = create<{ applied: TextPatch[] }>(() => ({ applied: [] }))

const ofText = (m: Memo, sourceGuid: string): boolean =>
  m.type === 'content' && m.sourceGuid === sourceGuid && !m.pdfRegion && !m.surveyCell && m.startPosition !== undefined && m.endPosition !== undefined

function putMemos(patch: TextPatch, forward: boolean): void {
  const changes = new Map(patch.memos.map((c) => [c.id, c]))
  const state = useMemoStore.getState()
  const newer = state.memos.filter((m) => ofText(m, patch.sourceGuid) && !patch.memoIds.has(m.guid))
  if (changes.size === 0 && newer.length === 0) return
  const mapping = newer.length
    ? compareTexts(forward ? patch.before : patch.after, asEdited(forward ? patch.after : patch.before)).mapping
    : null
  const added = new Set(newer.map((m) => m.guid))
  let changed = false
  const memos = state.memos.map((m) => {
    let place: { startPosition: number; endPosition: number } | undefined
    const own = changes.get(m.guid)
    if (own) {
      const from = forward ? own.before : own.after
      if (m.startPosition === from.startPosition && m.endPosition === from.endPosition) {
        const to = forward ? own.after : own.before
        place = { startPosition: to.startPosition, endPosition: to.endPosition }
      }
    } else if (mapping && added.has(m.guid)) {
      const start = m.startPosition!
      const span = mapping.map(start, m.endPosition!) ?? { start: mapping.point(start), end: mapping.point(start) }
      place = { startPosition: span.start, endPosition: span.end }
    }
    if (!place || (place.startPosition === m.startPosition && place.endPosition === m.endPosition)) return m
    changed = true
    return { ...m, ...place }
  })
  if (changed) useMemoStore.setState({ memos })
}

/** Every card of every map, open or saved, with `change` applied to it. */
function mapElements(change: (el: MapElement) => MapElement): void {
  const each = (list: MapElement[]): MapElement[] => {
    const next = list.map(change)
    return next.some((el, i) => el !== list[i]) ? next : list
  }
  const { maps } = useRelationshipMapStore.getState()
  let changed = false
  const next = Object.fromEntries(Object.entries(maps).map(([guid, map]) => {
    const elements = each(map.elements)
    const saved = each(map.lastSavedSnapshot.elements)
    if (elements === map.elements && saved === map.lastSavedSnapshot.elements) return [guid, map]
    changed = true
    return [guid, { ...map, elements, lastSavedSnapshot: { ...map.lastSavedSnapshot, elements: saved } }]
  }))
  if (changed) useRelationshipMapStore.setState({ maps: next })

  const project = useProjectStore.getState()
  let savedChanged = false
  const analyses = (project.savedAnalyses ?? []).map((a) => {
    if (a.toolType !== 'relationship-map') return a
    const config = a.config as unknown as RelationshipMapConfig
    const elements = each(config.elements ?? [])
    if (elements === config.elements || !config.elements) return a
    savedChanged = true
    return { ...a, config: { ...config, elements } as unknown as typeof a.config }
  })
  if (savedChanged) project.setSavedAnalyses(analyses)
}

export function allMapElements(): MapElement[] {
  return [
    ...Object.values(useRelationshipMapStore.getState().maps).flatMap((m) => m.elements),
    ...(useProjectStore.getState().savedAnalyses ?? []).flatMap((a) =>
      a.toolType === 'relationship-map' ? (a.config as unknown as RelationshipMapConfig).elements ?? [] : [])
  ]
}

function putElements(patch: TextPatch, forward: boolean): void {
  if (patch.elements.length === 0) return
  const changes = new Map(patch.elements.map((c) => [c.id, c]))
  mapElements((el) => {
    const own = changes.get(el.id)
    if (!own || el.sourceGuid !== patch.sourceGuid) return el
    const from = forward ? own.before : own.after
    if (el.startPosition !== from.startPosition || el.endPosition !== from.endPosition) return el
    return { ...el, ...(forward ? own.after : own.before) }
  })
}

function putAi(patch: TextPatch, forward: boolean): void {
  if (patch.proposals.length === 0 && patch.passages.length === 0) return
  const ai = useAiStore.getState()
  if (patch.proposals.length) {
    const changes = new Map(patch.proposals.map((c) => [c.id, c]))
    ai.setProposals((list) => list.map((p) => {
      const own = changes.get(p.id)
      if (!own || p.change.type !== 'addCoding') return p
      const from = forward ? own.before : own.after
      if (p.change.start !== from.start || p.change.end !== from.end) return p
      return { ...p, change: { ...p.change, ...(forward ? own.after : own.before) } }
    }))
  }
  if (patch.passages.length) {
    const refs = useAiStore.getState().refs
    const passages = { ...refs.passages }
    for (const c of patch.passages) {
      const from = forward ? c.before : c.after
      const now = passages[c.id]
      if (now && now.start === from.start && now.end === from.end) passages[c.id] = { ...now, ...(forward ? c.after : c.before) }
    }
    useAiStore.setState({ refs: { ...refs, passages } })
  }
}

/** Puts one edit's places forward (applying, Redo) or back (Undo). */
export function putPatch(patch: TextPatch, forward: boolean): void {
  putMemos(patch, forward)
  putElements(patch, forward)
  putAi(patch, forward)
}

/** Undo or Redo went to a moment when `then` were the edits in effect. */
export function restoreTextEdits(then: TextPatch[]): void {
  const now = useTextEdits.getState().applied
  if (now === then) return
  const kept = new Set(then)
  const had = new Set(now)
  for (const patch of [...now].reverse()) if (!kept.has(patch)) putPatch(patch, false)
  for (const patch of then) if (!had.has(patch)) putPatch(patch, true)
  useTextEdits.setState({ applied: then })
}
