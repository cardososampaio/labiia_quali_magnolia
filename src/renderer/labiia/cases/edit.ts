/**
 * Making and changing cases. A case is a code under the reserved top-level
 * code of cases, with what a code has no place for in the project's state.
 * Each function here is one operation: one Undo, one entry in the history.
 */
import type { Coding, PlainTextSelection, TextSource } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { lineStartOffsets, timeRangeOfSpan } from '../../components/DocumentViewer/video-time-utils'
import { generateGuid } from '../../utils/guid'
import { editLabiia, editRefused, recordEvent } from '../state/edit'
import type { CaseInfo, CaseRole } from '../state/model'
import { labiiaData } from '../state/store'
import { systemCodes } from '../system-codes'
import { ensureRoot } from '../system-codes/roots'
import { codePoints } from '../text-match/positions'
import { cellKeyOf, type CellRef } from './reach'

export interface ProjectCase extends CaseInfo { name: string; color?: string }

const COLOURS = ['#4e79a7', '#f28e2b', '#59a14f', '#b07aa1', '#e15759', '#76b7b2', '#9c755f', '#d37295', '#edc948', '#6b6ecf']

const blank = (codeGuid: string): CaseInfo => ({ codeGuid, role: 'participant', aliases: [], wholeSourceGuids: [] })

/** The project's cases, in their order. */
export function projectCases(): ProjectCase[] {
  const { cases } = labiiaData()
  return systemCodes('cases', useCodeStore.getState().codes).map((c) => ({ ...(cases[c.guid] ?? blank(c.guid)), name: c.name, color: c.color }))
}

/** How names are compared: without accents, capitals or extra spaces. */
export function nameKey(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** The case a label of a text stands for: the one of that name, or known by it. */
export function caseForLabel<T extends Pick<ProjectCase, 'name' | 'aliases'>>(label: string, cases: readonly T[]): T | undefined {
  const key = nameKey(label)
  return cases.find((c) => nameKey(c.name) === key) ?? cases.find((c) => c.aliases.some((a) => nameKey(a) === key))
}

function change(guids: readonly string[], to: (info: CaseInfo) => CaseInfo): void {
  editLabiia(({ cases }) => {
    const next = { ...cases }
    for (const g of guids) next[g] = to(cases[g] ?? blank(g))
    return { cases: next }
  })
}

const nameOf = (guid: string): string | undefined => useCodeStore.getState().findCode(guid)?.name

function add(name: string, info: Partial<Omit<CaseInfo, 'codeGuid'>>): string {
  const root = ensureRoot('cases')
  const count = systemCodes('cases', useCodeStore.getState().codes).length
  const guid = useCodeStore.getState().addCode(name.trim(), COLOURS[count % COLOURS.length], root.guid)
  change([guid], (c) => ({ ...c, ...info }))
  return guid
}

/** The new case's guid, or null when the project can't be changed or there is no name. */
export function createCase(name: string, info: Partial<Omit<CaseInfo, 'codeGuid'>> = {}): string | null {
  if (!name.trim() || editRefused()) return null
  const guid = add(name, info)
  recordEvent({ scope: 'case', action: 'create', target: { guid, name: name.trim() } })
  return guid
}

export function renameCase(guid: string, name: string): void {
  const before = nameOf(guid)
  if (!name.trim() || name.trim() === before || editRefused()) return
  useCodeStore.getState().renameCode(guid, name.trim())
  recordEvent({ scope: 'case', action: 'rename', target: { guid, name: name.trim() }, before, after: name.trim() })
}

export function recolorCase(guid: string, color: string): void {
  if (!editRefused()) useCodeStore.getState().recolorCode(guid, color)
}

export function setCaseRole(guids: readonly string[], role: CaseRole): void {
  const changed = guids.filter((g) => (labiiaData().cases[g] ?? blank(g)).role !== role)
  if (changed.length === 0 || editRefused()) return
  change(changed, (c) => ({ ...c, role }))
  recordEvent({ scope: 'case', action: 'role', target: changed.length === 1 ? { guid: changed[0], name: nameOf(changed[0]) } : undefined, after: role, counts: { cases: changed.length } })
}

/** The case, its marks in the documents and its characteristics; the documents stay. */
export function deleteCases(guids: readonly string[]): void {
  if (guids.length === 0 || editRefused()) return
  const names = guids.map(nameOf)
  for (const g of guids) useCodeStore.getState().removeCode(g)
  recordEvent({ scope: 'case', action: 'delete', target: guids.length === 1 ? { guid: guids[0], name: names[0] } : undefined, counts: { cases: guids.length } })
}

/** Several cases that are the same person become `into`, which goes on being
 *  recognised by the names of the others. */
export function mergeCases(guids: readonly string[], into: string): void {
  const others = guids.filter((g) => g !== into)
  if (others.length === 0 || editRefused()) return
  const names = others.map(nameOf).filter((n): n is string => !!n)
  for (const g of others) useCodeStore.getState().mergeIntoCode(g, into)
  const own = nameKey(nameOf(into) ?? '')
  change([into], (c) => ({ ...c, aliases: distinct([...c.aliases, ...names]).filter((a) => nameKey(a) !== own), mergedFrom: [...new Set([...c.mergedFrom ?? [], ...others])] }))
  recordEvent({ scope: 'case', action: 'merge', target: { guid: into, name: nameOf(into) }, before: names.join(', '), counts: { cases: others.length } })
}

function distinct(names: string[]): string[] {
  const seen = new Set<string>()
  return names.filter((n) => { const k = nameKey(n); return k !== '' && !seen.has(k) && !!seen.add(k) })
}

/** "These whole documents are of…": one case, or none. */
export function setWholeDocuments(sourceGuids: readonly string[], codeGuid: string | null): void {
  const docs = new Set(sourceGuids)
  if (docs.size === 0 || editRefused()) return
  let changed = false
  editLabiia(({ cases }) => {
    const next: Record<string, CaseInfo> = {}
    const all = codeGuid && !cases[codeGuid] ? { ...cases, [codeGuid]: blank(codeGuid) } : cases
    for (const [g, info] of Object.entries(all)) {
      const rest = info.wholeSourceGuids.filter((d) => !docs.has(d))
      const whole = g === codeGuid ? [...rest, ...docs] : rest
      const same = whole.length === info.wholeSourceGuids.length && whole.every((d) => info.wholeSourceGuids.includes(d))
      next[g] = same ? info : { ...info, wholeSourceGuids: whole }
      changed ||= !same
    }
    return changed ? { cases: next } : undefined
  })
  if (changed) recordEvent({ scope: 'case', action: codeGuid ? 'whole-document' : 'whole-document-off', target: codeGuid ? { guid: codeGuid, name: nameOf(codeGuid) } : undefined, counts: { documents: docs.size } })
}

/** One speaker of a document and whose speech it is. */
export interface SpeakerChoice {
  label: string
  /** An existing case, or a new one. */
  to: { codeGuid: string } | { name: string }
  role: CaseRole
  /** Where they speak, in code points; without the label or the time. A turn
   *  in a survey answer gives its words, which aren't in the document's text. */
  turns: { start: number; end: number; cell?: CellRef; text?: string }[]
}

/**
 * Gives each turn of a document to its speaker's case, making the cases that
 * are new: thousands of turns in one change. Recognising the speakers again
 * corrects what was said before: in a turn, the case given now takes the
 * place of any other. Two speakers given the same new name are one case.
 */
export function assignSpeakers(sourceGuid: string, choices: readonly SpeakerChoice[]): { cases: number; turns: number } | null {
  const doc = useDocumentStore.getState()
  const source = doc.sources.find((s) => s.guid === sourceGuid)
  if (!source || choices.length === 0 || editRefused()) return null

  const made = new Map<string, string>()
  const guidOf = (choice: SpeakerChoice): string => {
    if ('codeGuid' in choice.to) return choice.to.codeGuid
    const key = nameKey(choice.to.name)
    let guid = made.get(key)
    if (!guid) made.set(key, (guid = add(choice.to.name, { role: choice.role })))
    return guid
  }
  const given = choices.map((choice) => ({ choice, guid: guidOf(choice) }))

  // A label a case is already named by needs no alias.
  editLabiia(({ cases }) => {
    const next = { ...cases }
    for (const { choice, guid } of given) {
      const info = next[guid] ?? blank(guid)
      const known = nameKey(nameOf(guid) ?? '') === nameKey(choice.label)
      next[guid] = { ...info, role: choice.role, aliases: known ? info.aliases : distinct([...info.aliases, choice.label]) }
    }
    return { cases: next }
  })

  const { selections, turns } = withTurns(source, doc.sourceContents[sourceGuid] ?? '', given.map(({ choice, guid }) => ({ guid, turns: choice.turns })))
  useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => (x.guid === sourceGuid ? { ...x, selections } : x)) }))
  useProjectStore.getState().markDirty()
  const cases = new Set(given.map((g) => g.guid)).size
  recordEvent({ scope: 'case', action: 'speakers', target: { guid: sourceGuid, name: source.name }, counts: { cases, passages: turns } })
  return { cases, turns }
}

function withTurns(source: TextSource, content: string, given: { guid: string; turns: SpeakerChoice['turns'] }[]): { selections: PlainTextSelection[]; turns: number } {
  const isCase = new Set(systemCodes('cases', useCodeStore.getState().codes).map((c) => c.guid))
  const creatingUser = useProjectStore.getState().creatingUserGUID
  const now = new Date().toISOString()
  const key = (start: number, end: number, cell?: CellRef): string => `${cellKeyOf(cell)}\u0000${start}:${end}`
  const selections = [...source.selections]
  const byPlace = new Map<string, number>()
  selections.forEach((s, i) => { if (!s.pdfRegion && s.endPosition > s.startPosition) byPlace.set(key(s.startPosition, s.endPosition, s.surveyCell), i) })

  const points = codePoints(content)
  const lineTimes = (source.formatData as { lineTimes?: Record<string, number> } | undefined)?.lineTimes
  const timed = source.sourceType === 'video' && !!lineTimes && Object.keys(lineTimes).length > 0
  const offsets = timed ? lineStartOffsets(content) : undefined
  let turns = 0

  for (const { guid, turns: own } of given) {
    for (const { start, end, cell, text } of own) {
      if (end <= start) continue
      const coding: Coding = { guid: generateGuid(), codeGuid: guid, creatingUser, creationDateTime: now }
      const at = byPlace.get(key(start, end, cell))
      if (at === undefined) {
        const timeRange = offsets && !cell ? timeRangeOfSpan(offsets, start, end, lineTimes!) : undefined
        byPlace.set(key(start, end, cell), selections.push({
          guid: generateGuid(), name: text?.slice(0, 60) ?? points.slice(start, Math.min(end, start + 60)), startPosition: start, endPosition: end,
          pdfRegion: undefined, surveyCell: cell, creatingUser, creationDateTime: now, codings: [coding], ...(timeRange ? { timeRange } : {})
        }) - 1)
      } else {
        const s = selections[at]
        const rest = s.codings.filter((c) => !isCase.has(c.codeGuid))
        const same = s.codings.find((c) => c.codeGuid === guid)
        selections[at] = { ...s, codings: [...rest, same ?? coding] }
      }
      turns++
    }
  }
  return { selections, turns }
}

/** The other names a case is recognised by in new texts. */
export function setCaseAliases(guid: string, aliases: readonly string[]): void {
  const own = nameKey(nameOf(guid) ?? '')
  const next = distinct(aliases.map((a) => a.replace(/\s+/g, ' ').trim())).filter((a) => nameKey(a) !== own)
  const before = labiiaData().cases[guid]?.aliases ?? []
  if (next.length === before.length && next.every((a, i) => a === before[i])) return
  if (editRefused()) return
  change([guid], (c) => ({ ...c, aliases: next }))
  recordEvent({ scope: 'case', action: 'aliases', target: { guid, name: nameOf(guid) }, before: before.join(', '), after: next.join(', ') })
}

/**
 * Says that what is selected in a document is one case's speech. Like
 * recognising speakers, it takes the place of whoever had been given exactly
 * that passage. Returns how many passages changed.
 */
export function markSpeech(codeGuid: string, sourceGuid: string, turns: SpeakerChoice['turns']): number {
  const doc = useDocumentStore.getState()
  const source = doc.sources.find((s) => s.guid === sourceGuid)
  if (!source) return 0
  const families = new Set(systemCodes('cases', useCodeStore.getState().codes).map((c) => c.guid))
  if (!families.has(codeGuid)) return 0
  const theirs = new Set(source.selections.flatMap((s) => {
    const cases = s.codings.filter((c) => families.has(c.codeGuid))
    return !s.pdfRegion && cases.length === 1 && cases[0].codeGuid === codeGuid
      ? [`${cellKeyOf(s.surveyCell)}\u0000${s.startPosition}:${s.endPosition}`] : []
  }))
  const fresh = turns.filter((t) => t.end > t.start && !theirs.has(`${cellKeyOf(t.cell)}\u0000${t.start}:${t.end}`))
  if (fresh.length === 0 || editRefused()) return 0
  const { selections, turns: marked } = withTurns(source, doc.sourceContents[sourceGuid] ?? '', [{ guid: codeGuid, turns: fresh }])
  useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => (x.guid === sourceGuid ? { ...x, selections } : x)) }))
  useProjectStore.getState().markDirty()
  recordEvent({ scope: 'case', action: 'speech', target: { guid: codeGuid, name: nameOf(codeGuid) }, counts: { passages: marked, documents: 1 } })
  return marked
}

/**
 * Says of one speech, already marked, that it is another case's, or no
 * one's. By the passage itself, not its place: a passage of the researcher's
 * may sit at the same place.
 */
export function changeSpeech(sourceGuid: string, selectionGuid: string, to: string | null): boolean {
  const source = useDocumentStore.getState().sources.find((s) => s.guid === sourceGuid)
  const selection = source?.selections.find((s) => s.guid === selectionGuid)
  if (!source || !selection) return false
  const isCase = new Set(systemCodes('cases', useCodeStore.getState().codes).map((c) => c.guid))
  const speech = selection.codings.filter((c) => isCase.has(c.codeGuid))
  if (speech.length === 0 || (to !== null && (!isCase.has(to) || (speech.length === 1 && speech[0].codeGuid === to))) || editRefused()) return false

  const rest = selection.codings.filter((c) => !isCase.has(c.codeGuid))
  const codings = to === null ? rest : [...rest, {
    guid: generateGuid(), codeGuid: to, creatingUser: useProjectStore.getState().creatingUserGUID, creationDateTime: new Date().toISOString()
  }]
  const selections = codings.length === 0
    ? source.selections.filter((s) => s !== selection)
    : source.selections.map((s) => (s === selection ? { ...s, codings } : s))
  useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => (x.guid === sourceGuid ? { ...x, selections } : x)) }))
  useProjectStore.getState().markDirty()
  const code = to ?? speech[0].codeGuid
  recordEvent({ scope: 'case', action: to === null ? 'speech-off' : 'speech', target: { guid: code, name: nameOf(code) }, counts: { passages: 1, documents: 1 } })
  return true
}
