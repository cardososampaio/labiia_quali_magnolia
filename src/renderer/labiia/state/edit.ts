/**
 * Changing the open project's labiia_quali state. Every change goes through
 * here, so that it is saved: the project is marked as edited, which is also
 * what refuses edits while someone else has the project checked out.
 */
import { useProjectStore } from '../../stores/project-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useLabiiaState } from './store'
import type { LabiiaData, ProjectEvent } from './model'

/** A project saved by a newer version, or in use by someone else, can't be
 *  changed. For operations that would change several things before finding out. */
export function editRefused(): boolean {
  const project = useProjectStore.getState()
  const other = project.checkoutMarker && project.checkoutMarker.userName !== usePreferencesStore.getState().userName.trim()
  if (!project.newerFormat && !other) return false
  project.markDirty() // says why
  return true
}

/** Replaces the parts `change` returns. Returning nothing, or only parts
 *  that are already so, changes nothing and doesn't mark the project edited. */
export function editLabiia(change: (data: LabiiaData) => Partial<LabiiaData> | undefined): void {
  const { data } = useLabiiaState.getState()
  const parts = change(data)
  if (!parts || Object.entries(parts).every(([k, v]) => data[k as keyof LabiiaData] === v)) return
  useLabiiaState.setState({ data: { ...data, ...parts } })
  useProjectStore.getState().markDirty()
}

/**
 * Records an operation in the project's history: who, when, on what, and how
 * many. `undoable` (the default) is for operations Undo takes back; record
 * them together with the change. An export or a restore point is not one.
 */
export function recordEvent(
  event: Omit<ProjectEvent, 'id' | 'at' | 'user' | 'origin'> & { origin?: ProjectEvent['origin'] },
  opts: { undoable?: boolean } = {}
): ProjectEvent {
  const full: ProjectEvent = {
    origin: 'edit', ...event, id: crypto.randomUUID(), at: new Date().toISOString(), user: usePreferencesStore.getState().userName.trim()
  }
  useLabiiaState.setState((s) => ({
    events: [...s.events, full],
    inEffect: opts.undoable === false ? s.inEffect : [...s.inEffect, full]
  }))
  useProjectStore.getState().markDirty()
  return full
}

/** recordEvent for the many operations done in one step: one change to the history. */
export function recordEvents(events: readonly Omit<ProjectEvent, 'id' | 'at' | 'user' | 'origin'>[]): void {
  if (events.length === 0) return
  const at = new Date().toISOString()
  const user = usePreferencesStore.getState().userName.trim()
  const full = events.map((e): ProjectEvent => ({ origin: 'edit', ...e, id: crypto.randomUUID(), at, user }))
  useLabiiaState.setState((s) => ({ events: s.events.concat(full), inEffect: s.inEffect.concat(full) }))
  useProjectStore.getState().markDirty()
}

/** The researcher's reason for an operation, written at any time. */
export function justifyEvent(id: string, text: string): void {
  const value = text.trim()
  useLabiiaState.setState((s) => ({
    events: s.events.map((e) => {
      if (e.id !== id) return e
      const { justification: _old, ...rest } = e
      return value ? { ...rest, justification: value } : rest
    })
  }))
  useProjectStore.getState().markDirty()
}
