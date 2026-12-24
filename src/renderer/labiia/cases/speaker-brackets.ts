/**
 * Who says what, in a document being read.
 *
 * A case's speech is a coded passage like any other, but it is not one of
 * the researcher's codes: the readers draw no bracket, highlight or menu
 * item for it (they take `analyticSelections`). It shows instead as the
 * name of the case beside each speech, which can be turned off.
 */
import { create } from 'zustand'
import type { Code, PlainTextSelection } from '../../models/types'
import { generateGuid } from '../../utils/guid'
import { systemCodes, systemFamilies } from '../system-codes'

const byTree = new WeakMap<object, Map<string, Code>>()

/** The codes that are cases, by guid. */
export function caseCodes(codes: Code[]): Map<string, Code> {
  let out = byTree.get(codes)
  if (!out) {
    out = new Map()
    if (systemFamilies(codes).size > 0) {
      const walk = (list: Code[]) => { for (const c of list) { out!.set(c.guid, c); walk(c.children ?? []) } }
      walk(systemCodes('cases', codes))
    }
    byTree.set(codes, out)
  }
  return out
}

/** One speech: from where to where, and whose. */
export interface SpeakerTurn {
  selectionGuid: string
  codingGuid: string
  codeGuid: string
  name: string
  color?: string
  /** Code points, in the document or in the cell; without the label. */
  start: number
  end: number
}

/** The speeches marked in `selections`, in order. A passage of a case inside
 *  a speech already listed for it is the same speech. */
export function speakerTurns(selections: readonly PlainTextSelection[], codes: Code[]): SpeakerTurn[] {
  const cases = caseCodes(codes)
  if (cases.size === 0) return []
  const found: SpeakerTurn[] = []
  for (const s of selections) {
    if (s.pdfRegion || s.endPosition <= s.startPosition) continue
    for (const coding of s.codings) {
      const code = cases.get(coding.codeGuid)
      if (code) {
        found.push({ selectionGuid: s.guid, codingGuid: coding.guid, codeGuid: code.guid, name: code.name, color: code.color, start: s.startPosition, end: s.endPosition })
      }
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const reach = new Map<string, number>()
  return found.filter((t) => {
    if (t.end <= (reach.get(t.codeGuid) ?? 0)) return false
    reach.set(t.codeGuid, t.end)
    return true
  })
}

export interface SpeakerLines {
  /** Line → the speeches that begin on it. */
  starts: Map<number, SpeakerTurn[]>
  /** Line → the speech it is part of. */
  along: (SpeakerTurn | undefined)[]
}

/** Where each speech sits among the lines. A speech over several lines is
 *  named once, on its first. */
export function speakerLines(turns: readonly SpeakerTurn[], lineStarts: readonly number[]): SpeakerLines {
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
  const starts = new Map<number, SpeakerTurn[]>()
  const along = new Array<SpeakerTurn | undefined>(lineStarts.length)
  for (const turn of turns) {
    const first = lineOf(turn.start)
    const here = starts.get(first)
    if (here) here.push(turn)
    else starts.set(first, [turn])
    for (let line = first, last = lineOf(turn.end - 1); line <= last; line++) along[line] = turn
  }
  return { starts, along }
}

/** A passage that is a speech and also the researcher's becomes two at the
 *  same place, so that moving or resizing what the researcher coded leaves
 *  the speech where it was. The researcher's keeps the guid, which memos of
 *  records and whoever is resizing it hold. */
export function separateSpeech(selections: PlainTextSelection[], selectionGuid: string, codes: Code[]): PlainTextSelection[] {
  const cases = caseCodes(codes)
  const at = selections.findIndex((s) => s.guid === selectionGuid)
  if (cases.size === 0 || at < 0) return selections
  const selection = selections[at]
  const speech = selection.codings.filter((c) => cases.has(c.codeGuid))
  if (speech.length === 0 || speech.length === selection.codings.length) return selections
  const out = [...selections]
  out[at] = { ...selection, codings: selection.codings.filter((c) => !cases.has(c.codeGuid)) }
  out.push({ ...selection, guid: generateGuid(), codings: speech })
  return out
}

// ── The person's choice ───────────────────────────────────────────────

const STORAGE_KEY = 'labiia.showSpeakers'

function saved(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) !== '0' } catch { return true }
}

/** Whether speakers are named beside the text; on until turned off. A choice
 *  of the person at this computer, not part of the project. */
export const useShowSpeakers = create<{ show: boolean; set: (show: boolean) => void }>((set) => ({
  show: saved(),
  set: (show) => {
    try { localStorage.setItem(STORAGE_KEY, show ? '1' : '0') } catch { /* viewing convenience only */ }
    set({ show })
  }
}))
