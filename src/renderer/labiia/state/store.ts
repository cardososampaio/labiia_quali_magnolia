/**
 * The open project's labiia_quali state (see model.ts).
 *
 * It enters with the project (project-store's loadProject) and leaves with it
 * (collectProject), in the same step as the codes and documents it refers to,
 * so one project's cases can never show up in another. A new project starts
 * with none.
 *
 * Undo brings back everything except the history of operations: undoing adds
 * an entry to it instead of removing one.
 */
import { create } from 'zustand'
import { EMPTY_DATA, STATE_FORMAT, normalizeState, type LabiiaData, type LabiiaState, type ProjectEvent } from './model'

interface StateStore {
  data: LabiiaData
  events: ProjectEvent[]
  /** The operations whose effect is in the project now, that Undo can take back. */
  inEffect: ProjectEvent[]
}

export const useLabiiaState = create<StateStore>(() => ({ data: EMPTY_DATA, events: [], inEffect: [] }))

export function labiiaData(): LabiiaData {
  return useLabiiaState.getState().data
}

/** A project was opened (its state as read from the file) or created (none). */
export function loadLabiiaState(saved: unknown): void {
  useLabiiaState.setState({ ...normalizeState(saved), inEffect: [] })
}

/** The state as it is saved with the project, or nothing when there is none. */
export function savedLabiiaState(): LabiiaState | undefined {
  const { data, events } = useLabiiaState.getState()
  if (data === EMPTY_DATA && events.length === 0) return undefined
  return { format: STATE_FORMAT, ...data, events }
}

/** What Undo keeps of it. */
export type LabiiaSnapshot = Pick<StateStore, 'data' | 'inEffect'>

export function snapshotLabiia(): LabiiaSnapshot {
  const { data, inEffect } = useLabiiaState.getState()
  return { data, inEffect }
}

/** Undo or Redo: the state as it was, and an entry in the history for each
 *  operation taken back or done again. */
export function restoreLabiia(then: LabiiaSnapshot, by: 'undo' | 'redo' | undefined): void {
  const now = useLabiiaState.getState()
  const kept = new Set(then.inEffect.map((e) => e.id))
  const had = new Set(now.inEffect.map((e) => e.id))
  const at = new Date().toISOString()
  const changed = [
    ...now.inEffect.filter((e) => !kept.has(e.id)).reverse(),
    ...then.inEffect.filter((e) => !had.has(e.id))
  ]
  const events = changed.map((e): ProjectEvent => ({ ...e, id: crypto.randomUUID(), at, origin: by ?? 'undo' }))
  useLabiiaState.setState({ data: then.data, inEffect: then.inEffect, events: events.length ? [...now.events, ...events] : now.events })
}
