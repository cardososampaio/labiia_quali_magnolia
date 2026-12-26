/**
 * Citations of matrices that are gone. Deleting a matrix, or closing one
 * never saved, takes its texts with it; what they rested on is left out when
 * the project is saved. Until then nothing is lost, so whatever brings the
 * matrix back finds its citations.
 */
import type { PersistedTab, SavedAnalysis } from '../../models/types'
import type { LabiiaState } from '../state/model'

export function withoutLooseCitations(state: LabiiaState | undefined, saved: readonly SavedAnalysis[] | undefined, tabs: readonly PersistedTab[]): LabiiaState | undefined {
  if (!state || state.citations.length === 0) return state
  const matrices = new Set((saved ?? []).map((a) => a.guid))
  for (const tab of tabs) {
    const draft = tab.kind === 'analysis' ? (tab.adhocConfig as { draftGuid?: unknown } | undefined)?.draftGuid : undefined
    if (typeof draft === 'string') matrices.add(draft)
  }
  const citations = state.citations.filter((c) => matrices.has(c.matrixGuid))
  return citations.length === state.citations.length ? state : { ...state, citations }
}
