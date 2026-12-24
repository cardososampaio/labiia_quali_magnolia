/**
 * Where the evidence of records is in a document being read.
 *
 * Evidence is a coded passage, but not one of the researcher's codes: the
 * readers draw no bracket, highlight or menu item for it. It shows instead as
 * a small card icon beside the text, which can be turned off.
 */
import { create } from 'zustand'
import type { Code, PdfRegionSelection, PlainTextSelection } from '../../models/types'
import type { ExtractionRecord } from '../state/model'
import { systemCodes, systemFamilies } from '../system-codes'
import { evidenceIndex, supportedBy } from './evidence-index'

const byTree = new WeakMap<object, Map<string, Code>>()

/** The codes of the record types, by guid. */
export function recordCodes(codes: Code[]): Map<string, Code> {
  let out = byTree.get(codes)
  if (!out) {
    out = new Map()
    if (systemFamilies(codes).size > 0) {
      const walk = (list: Code[]) => { for (const c of list) { out!.set(c.guid, c); walk(c.children ?? []) } }
      walk(systemCodes('records', codes))
    }
    byTree.set(codes, out)
  }
  return out
}

export function hasEvidence(selections: readonly PlainTextSelection[], codes: Code[]): boolean {
  const types = recordCodes(codes)
  return types.size > 0 && selections.some((s) => s.codings.some((c) => types.has(c.codeGuid)))
}

/** One passage that supports records. */
export interface RecordMark {
  selectionGuid: string
  /** Code points, in the document or in the cell; both 0 for an area. */
  start: number
  end: number
  region?: PdfRegionSelection
  color: string
  /** The names of the types of the records it supports. */
  names: string
}

/** The evidence among `selections`, in reading order. */
export function recordMarks(
  selections: readonly PlainTextSelection[], codes: Code[], records: readonly ExtractionRecord[], sourceGuid: string
): RecordMark[] {
  const types = recordCodes(codes)
  if (types.size === 0 || records.length === 0) return []
  const index = evidenceIndex(records)
  const out: RecordMark[] = []
  for (const s of selections) {
    const marked = s.codings.filter((c) => types.has(c.codeGuid))
    if (marked.length === 0 || supportedBy(index, sourceGuid, s).length === 0) continue
    out.push({
      selectionGuid: s.guid, start: s.startPosition, end: s.endPosition,
      ...(s.pdfRegion ? { region: s.pdfRegion } : {}),
      color: types.get(marked[0].codeGuid)!.color || '#888',
      names: [...new Set(marked.map((c) => types.get(c.codeGuid)!.name))].join(', ')
    })
  }
  return out.sort((a, b) => a.start - b.start || b.end - a.end)
}

export interface RecordLines {
  /** Line → the passages that begin on it. */
  starts: Map<number, RecordMark[]>
  /** Line → a passage it is part of. */
  along: (RecordMark | undefined)[]
}

/** Where each passage sits among the lines; `marks` in reading order. */
export function recordLines(marks: readonly RecordMark[], lineStarts: readonly number[]): RecordLines {
  const lineOf = (position: number): number => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineStarts[mid] <= position) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const starts = new Map<number, RecordMark[]>()
  const along = new Array<RecordMark | undefined>(lineStarts.length)
  // Lines already covered are not gone over again, so that many long
  // overlapping passages cost no more than the document's lines.
  let covered = 0
  for (const mark of marks) {
    if (mark.region || mark.end <= mark.start) continue
    const first = lineOf(mark.start)
    const here = starts.get(first)
    if (here) here.push(mark)
    else starts.set(first, [mark])
    const last = lineOf(mark.end - 1)
    for (let line = Math.max(first, covered); line <= last; line++) along[line] = mark
    covered = Math.max(covered, last + 1)
  }
  return { starts, along }
}

// ── The person's choice ───────────────────────────────────────────────

const STORAGE_KEY = 'labiia.showRecords'

function saved(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) !== '0' } catch { return true }
}

/** Whether evidence is marked beside the text; on until turned off. A choice
 *  of the person at this computer, not part of the project. */
export const useShowRecords = create<{ show: boolean; set: (show: boolean) => void }>((set) => ({
  show: saved(),
  set: (show) => {
    try { localStorage.setItem(STORAGE_KEY, show ? '1' : '0') } catch { /* viewing convenience only */ }
    set({ show })
  }
}))

// ── What is open ──────────────────────────────────────────────────────

export interface RecordCardTarget {
  sourceGuid: string
  /** The passages the icon stands for. */
  selectionGuids: string[]
  anchor: HTMLElement
}

export const useRecordCard = create<{ target: RecordCardTarget | null; open: (t: RecordCardTarget) => void; close: () => void }>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null })
}))
