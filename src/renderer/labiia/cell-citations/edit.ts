/**
 * Citing passages in the cells of a Framework Matrix. Each function that
 * changes the citations is one operation: one Undo, one entry in the history.
 */
import { usePreferencesStore } from '../../stores/preferences-store'
import { generateGuid } from '../../utils/guid'
import { editLabiia, editRefused, recordEvent } from '../state/edit'
import { labiiaData } from '../state/store'
import type { CellCitation, CitationRole, EvidenceRef } from '../state/model'

export interface CitedCell {
  matrixGuid: string
  /** summaryKey of the row and the code. */
  cell: string
  /** Row and code, for the history. */
  name: string
}

const target = (cell: Pick<CitedCell, 'matrixGuid' | 'name'>): { guid: string; name: string } => ({ guid: cell.matrixGuid, name: cell.name })

/** Cites passages. The caller has seen that the cell doesn't cite them yet. */
export function citePassages(cell: CitedCell, evidence: readonly EvidenceRef[], role: CitationRole): void {
  if (evidence.length === 0 || editRefused()) return
  const createdBy = usePreferencesStore.getState().userName.trim()
  const createdAt = new Date().toISOString()
  const cited = evidence.map((e): CellCitation => ({
    guid: generateGuid(), matrixGuid: cell.matrixGuid, cell: cell.cell, evidence: e, role, ...(createdBy ? { createdBy } : {}), createdAt
  }))
  editLabiia(({ citations }) => ({ citations: [...citations, ...cited] }))
  recordEvent({ scope: 'citation', action: 'create', target: target(cell), ...(cited.length > 1 ? { counts: { passages: cited.length } } : {}) })
}

export const citePassage = (cell: CitedCell, evidence: EvidenceRef, role: CitationRole): void => citePassages(cell, [evidence], role)

export function changeCitation(cell: CitedCell, guid: string, to: { role?: CitationRole; note?: string }): void {
  const before = labiiaData().citations.find((c) => c.guid === guid)
  if (!before) return
  const { note: _note, ...rest } = before
  const note = (to.note ?? before.note ?? '').trim()
  const next: CellCitation = { ...rest, role: to.role ?? before.role, ...(note ? { note } : {}) }
  if ((next.role === before.role && next.note === before.note) || editRefused()) return
  editLabiia(({ citations }) => ({ citations: citations.map((c) => (c.guid === guid ? next : c)) }))
  recordEvent({ scope: 'citation', action: 'properties', target: target(cell) })
}

export function removeCitation(cell: CitedCell, guid: string): void {
  if (!labiiaData().citations.some((c) => c.guid === guid) || editRefused()) return
  editLabiia(({ citations }) => ({ citations: citations.filter((c) => c.guid !== guid) }))
  recordEvent({ scope: 'citation', action: 'delete', target: target(cell) })
}

/** What was cited for a case merged into another passes to the cell its text is joined to. */
export function moveCitations(matrixGuid: string, from: string, to: string): void {
  const moves = (c: CellCitation): boolean => c.matrixGuid === matrixGuid && c.cell === from
  if (!labiiaData().citations.some(moves) || editRefused()) return
  editLabiia(({ citations }) => ({ citations: citations.map((c) => (moves(c) ? { ...c, cell: to } : c)) }))
}

/** The citations of cells that leave a matrix, with their row or column. */
export function dropCitations(matrixGuid: string, name: string, leaves: (cell: string) => boolean): void {
  const goes = (c: CellCitation): boolean => c.matrixGuid === matrixGuid && leaves(c.cell)
  const count = labiiaData().citations.filter(goes).length
  if (count === 0 || editRefused()) return
  editLabiia(({ citations }) => ({ citations: citations.filter((c) => !goes(c)) }))
  recordEvent({ scope: 'citation', action: 'delete', target: { guid: matrixGuid, name }, counts: { passages: count } })
}
