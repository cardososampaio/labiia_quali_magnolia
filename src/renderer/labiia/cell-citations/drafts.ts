/**
 * The AI's drafts that wait beside a cell, and taking one to it: the passages
 * it rests on become citations of the cell, in one operation. The text is
 * written by the matrix itself, which is the only one that writes in a cell.
 */
import { useAiStore, type AiProposal } from '../../stores/ai-store'
import { useDocumentStore } from '../../stores/document-store'
import { approve, deny } from '../../utils/ai/apply'
import type { DraftSummaryChange } from '../../utils/ai/fill'
import { evidenceOf, passageText, placeOf } from '../records/evidence'
import type { CellCitation, EvidenceRef } from '../state/model'
import { editRefused } from '../state/edit'
import { citePassages, type CitedCell } from './edit'

export type CellDraft = AiProposal & { change: DraftSummaryChange }

const waits = (p: AiProposal, matrixGuid: string): p is CellDraft =>
  p.change.type === 'draftSummary' && p.change.matrixGuid === matrixGuid && !p.change.used && (p.status === 'pending' || p.status === 'approved')

/** The drafts not yet used nor refused, by cell, the newest first. */
export function draftsByCell(proposals: readonly AiProposal[], matrixGuid: string): Map<string, CellDraft[]> {
  const out = new Map<string, CellDraft[]>()
  for (const p of proposals) {
    if (!waits(p, matrixGuid)) continue
    out.set(p.change.cell, [p, ...out.get(p.change.cell) ?? []])
  }
  return out
}

/** The passages a draft rests on, as they are now: one that lost the quoted
 *  words, or the code, no longer supports it. */
export function passagesOf(draft: DraftSummaryChange): EvidenceRef[] {
  const { sources } = useDocumentStore.getState()
  const out = new Map<string, EvidenceRef>()
  for (const q of draft.quotes) {
    const source = sources.find((s) => s.guid === q.sourceGuid)
    const selection = source?.selections.find((s) => s.guid === q.selectionGuid)
    if (!source || !selection?.codings.some((c) => c.codeGuid === draft.codeGuid) || !passageText(source, selection).includes(q.text)) continue
    out.set(selection.guid, evidenceOf(source, selection))
  }
  return [...out.values()]
}

/** Takes a draft: approved if it wasn't, its passages cited, and out of the
 *  way. Gives the text for the cell, or why it can't be had. */
export function takeDraft(cell: CitedCell, draft: CellDraft, citations: readonly CellCitation[]): { text: string } | { failure: string } | null {
  if (editRefused()) return null
  if (draft.status === 'pending') {
    approve([draft.id])
    const now = useAiStore.getState().proposals.find((p) => p.id === draft.id)
    if (now?.status !== 'approved') return { failure: now?.failure ?? '' }
  }
  const already = new Set(citations.map((c) => placeOf(c.evidence)?.selection?.guid))
  citePassages(cell, passagesOf(draft.change).filter((e) => !already.has(e.selectionGuid)), 'supports')
  useAiStore.getState().setProposals((all) => all.map((p) => (p.id === draft.id ? { ...p, change: { ...draft.change, used: true as const } } : p)))
  return { text: draft.change.text }
}

/** Refuses a draft, also one approved in the Viewer and not used. */
export function refuseDraft(draft: CellDraft): void {
  if (editRefused()) return
  if (draft.status === 'pending') { deny([draft.id]); return }
  useAiStore.getState().setProposals((all) => all.map((p) => (p.id === draft.id ? { ...p, status: 'denied' as const, decidedAt: new Date().toISOString() } : p)))
}
