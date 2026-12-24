/**
 * Which records a passage supports, for a reader that asks it of every coded
 * passage of a document: the records are gone through once, not once for each
 * passage.
 */
import type { PlainTextSelection } from '../../models/types'
import { cellKeyOf } from '../cases/reach'
import type { EvidenceRef, ExtractionRecord } from '../state/model'

export interface Supported {
  record: ExtractionRecord
  /** The record's own reference to the passage, which is what taking it out needs. */
  evidence: EvidenceRef
}

export interface EvidenceIndex {
  bySelection: Map<string, Supported[]>
  byPlace: Map<string, Supported[]>
}

const placeKey = (sourceGuid: string, cell: EvidenceRef['surveyCell'], start: number, end: number): string =>
  `${sourceGuid}\u0000${cellKeyOf(cell)}\u0000${start}\u0000${end}`

const known = new WeakMap<readonly ExtractionRecord[], EvidenceIndex>()

/** Kept while the records stay as they are (they are replaced, never changed). */
export function evidenceIndex(records: readonly ExtractionRecord[]): EvidenceIndex {
  let index = known.get(records)
  if (index) return index
  const bySelection = new Map<string, Supported[]>()
  const byPlace = new Map<string, Supported[]>()
  const add = (map: Map<string, Supported[]>, key: string, found: Supported): void => {
    const list = map.get(key)
    if (list) list.push(found)
    else map.set(key, [found])
  }
  for (const record of records) {
    for (const evidence of record.evidence) {
      const found = { record, evidence }
      add(bySelection, evidence.selectionGuid, found)
      const { start, end } = evidence
      if (start !== undefined && end !== undefined && end > start) add(byPlace, placeKey(evidence.sourceGuid, evidence.surveyCell, start, end), found)
    }
  }
  index = { bySelection, byPlace }
  known.set(records, index)
  return index
}

/**
 * The records that a passage of `sourceGuid` supports, each once. A passage
 * is known by its guid or, when that changed (merged copies, files edited
 * elsewhere), by being at the very same place.
 */
export function supportedBy(index: EvidenceIndex, sourceGuid: string, selection: PlainTextSelection): Supported[] {
  const byGuid = index.bySelection.get(selection.guid)
  const byPlace = selection.pdfRegion || selection.timeRange
    ? undefined
    : index.byPlace.get(placeKey(sourceGuid, selection.surveyCell, selection.startPosition, selection.endPosition))
  if (!byGuid && !byPlace) return []
  const out = new Map<string, Supported>()
  for (const found of [...(byGuid ?? []), ...(byPlace ?? [])]) {
    if (found.evidence.sourceGuid === sourceGuid && !out.has(found.record.guid)) out.set(found.record.guid, found)
  }
  return [...out.values()]
}
