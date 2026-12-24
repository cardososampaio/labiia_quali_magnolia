/**
 * The evidence of records and relations kept in step with a text that is
 * edited as it's typed (notes and transcripts): the passage itself moves with
 * its codings, and the place and words kept with the record follow it.
 */
import { useLabiiaState } from '../state/store'
import { editLabiia } from '../state/edit'
import type { EvidenceRef } from '../state/model'
import { movedEvidence, slicer } from './plan'
import type { Span } from './diff'

export function reanchorEvidence(sourceGuid: string, content: string, map: (start: number, end: number) => Span | null): void {
  const { records, links } = useLabiiaState.getState().data
  const here = (e: EvidenceRef): boolean => e.sourceGuid === sourceGuid && !e.surveyCell
  if (!records.some((r) => r.evidence.some(here)) && !links.some((l) => l.evidence && here(l.evidence))) return
  let textAt: ((start: number, end: number) => string) | undefined
  const move = (e: EvidenceRef): EvidenceRef => (here(e) ? movedEvidence(e, map, (textAt ??= slicer(content))) : e)
  const nextRecords = records.map((r) => {
    const evidence = r.evidence.map(move)
    return evidence.every((e, i) => e === r.evidence[i]) ? r : { ...r, evidence }
  })
  const nextLinks = links.map((l) => {
    const evidence = l.evidence && move(l.evidence)
    return evidence === l.evidence ? l : { ...l, evidence }
  })
  editLabiia(() => ({
    records: nextRecords.some((r, i) => r !== records[i]) ? nextRecords : records,
    links: nextLinks.some((l, i) => l !== links[i]) ? nextLinks : links
  }))
}
