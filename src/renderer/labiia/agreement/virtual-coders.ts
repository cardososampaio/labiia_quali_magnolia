/**
 * Coders that don't come from a project file: their codings are put together
 * in memory (an AI analysis, say) and compared like anybody's. Whoever makes
 * them registers a provider; the agreement tool lists what it offers beside
 * the project files.
 *
 * A coder that judged units of text (paragraphs, answers) rather than marking
 * passages of its own choosing says which: the others are then read by the
 * same units (`alignCoders`), or a passage shorter than its paragraph would
 * count as a disagreement by itself.
 */
import { create } from 'zustand'
import type { PlainTextSelection, TextSource } from '../../models/types'
import { analyticCodes, analyticSources } from '../system-codes'
import { comparableText, segmentForSelection, type CoderProject } from '../../components/Analysis/intercoder/intercoder-model'

/** A unit of text a virtual coder judged, coded or not. */
export interface CoderUnit {
  sourceGuid: string
  surveyCell?: { respondentId: string; questionId: string }
  start: number
  end: number
}

export interface VirtualCoder {
  /** The same every time: a saved comparison looks the coder up by it. */
  id: string
  label: string
  /** Said where the coder is chosen. */
  description: string
  load(): CoderProject
  /** The only documents (guids of the project `load` returns) this coder is compared on. */
  documents?: string[]
  /** What the reader of the figures must know, said with them. */
  notice?: string
  /** The units it judged, when it judges by unit. */
  units?: CoderUnit[]
}

/** A virtual coder as the list of coders keeps it, where a file has its path. */
export const VIRTUAL_PREFIX = 'virtual:'

export function isVirtualCoderPath(path: string): boolean {
  return path.startsWith(VIRTUAL_PREFIX)
}

const providers = new Set<() => VirtualCoder[]>()

/** Changes when a provider has more to offer (it read its files, say). */
export const useVirtualCodersVersion = create<number>(() => 0)

export function virtualCodersChanged(): void {
  useVirtualCodersVersion.setState((v) => v + 1, true)
}

/** Returns the function that takes the provider away again. */
export function registerVirtualCoders(provider: () => VirtualCoder[]): () => void {
  providers.add(provider)
  return () => { providers.delete(provider) }
}

export interface OfferedCoder extends VirtualCoder { path: string }

/** Everything on offer now. A provider that fails offers nothing. */
export function offeredCoders(): OfferedCoder[] {
  return [...providers].flatMap((provider) => {
    try {
      return provider().map((c): OfferedCoder => ({
        id: c.id, label: c.label, description: c.description, documents: c.documents, notice: c.notice, units: c.units,
        load: () => c.load(), path: VIRTUAL_PREFIX + c.id
      }))
    } catch (err) {
      console.error('Virtual coders:', err)
      return []
    }
  })
}

/** The offered coder's project, ready to be compared. */
export function loadOffered(coder: OfferedCoder): CoderProject {
  const project = coder.load()
  const documents = coder.documents ?? project.documents
  return {
    ...project,
    id: coder.path,
    label: coder.label,
    filePath: null,
    codes: analyticCodes(project.codes),
    sources: analyticSources(project.sources, project.codes),
    ...(documents ? { documents } : {})
  }
}

const lineOf = (cell: { respondentId: string; questionId: string } | undefined): string =>
  cell ? `cell:${cell.respondentId}:${cell.questionId}` : ''

/** The units of one text, by where they start, with the furthest end so far. */
interface Line {
  units: { start: number; end: number; cell?: CoderUnit['surveyCell'] }[]
  reach: number[]
}

/** The units of the virtual coders, by document and by text of it. */
function unitLines(units: readonly CoderUnit[]): Map<string, Map<string, Line>> {
  const out = new Map<string, Map<string, Line>>()
  const seen = new Set<string>()
  for (const u of [...units].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const line = lineOf(u.surveyCell)
    const key = `${u.sourceGuid} ${line} ${u.start} ${u.end}`
    if (seen.has(key)) continue
    seen.add(key)
    let doc = out.get(u.sourceGuid)
    if (!doc) out.set(u.sourceGuid, (doc = new Map()))
    let own = doc.get(line)
    if (!own) doc.set(line, (own = { units: [], reach: [] }))
    own.units.push({ start: u.start, end: u.end, ...(u.surveyCell ? { cell: u.surveyCell } : {}) })
    own.reach.push(Math.max(u.end, own.reach[own.reach.length - 1] ?? 0))
  }
  return out
}

/** One document's codings on the units: a unit has a code when any passage of
 *  it was marked with it. What is marked outside the units, on a page or on a
 *  timeline is not read. */
function onUnits(source: TextSource, text: string, lines: Map<string, Line>): PlainTextSelection[] {
  const found = new Map<string, { line: string; at: number; codes: Set<string> }>()
  for (const sel of source.selections) {
    if (!sel.codings.length) continue
    const seg = segmentForSelection(source, text, sel)
    if (!seg || seg.ch !== 'text') continue
    const line = lines.get(seg.line)
    if (!line) continue
    // The first unit that may still reach the passage.
    let low = 0
    let high = line.units.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (line.reach[mid] > seg.start) high = mid
      else low = mid + 1
    }
    for (let i = low; i < line.units.length && line.units[i].start < seg.end; i++) {
      if (line.units[i].end <= seg.start) continue
      const key = `${seg.line} ${i}`
      let unit = found.get(key)
      if (!unit) found.set(key, (unit = { line: seg.line, at: i, codes: new Set() }))
      for (const c of sel.codings) unit.codes.add(c.codeGuid)
    }
  }
  return [...found].map(([key, { line, at, codes }]) => {
    const u = lines.get(line)!.units[at]
    const guid = `unit ${source.guid} ${key}`
    return {
      guid, name: '', startPosition: u.start, endPosition: u.end,
      ...(u.cell ? { surveyCell: u.cell } : {}),
      codings: [...codes].map((codeGuid) => ({ guid: `${guid} ${codeGuid}`, codeGuid }))
    } as PlainTextSelection
  })
}

/**
 * The coders as they are compared: with a coder that judges by unit among
 * them, the codings of every other are read by those units, in the documents
 * it judged. Without one, the coders are returned as they are.
 */
export function alignCoders(coders: CoderProject[], offered: readonly OfferedCoder[]): CoderProject[] {
  const byPath = new Map(offered.map((o) => [o.path, o]))
  const judges = coders.filter((c) => byPath.get(c.id)?.units)
  if (!judges.length) return coders
  const lines = unitLines(judges.flatMap((c) => byPath.get(c.id)!.units!))
  const reference = new Map<string, { judge: CoderProject; source: TextSource }>()
  const named = new Map<string, string>()
  const nameKey = (s: TextSource): string => `${s.sourceType ?? 'text'} ${s.name}`
  for (const judge of judges) {
    for (const source of judge.sources) {
      if (!lines.has(source.guid)) continue
      reference.set(source.guid, { judge, source })
      named.set(nameKey(source), source.guid)
    }
  }
  return coders.map((coder) => {
    if (byPath.get(coder.id)?.units) return coder
    return {
      ...coder,
      sources: coder.sources.map((source) => {
        const guid = reference.has(source.guid) ? source.guid : named.get(nameKey(source))
        const ref = guid === undefined ? undefined : reference.get(guid)
        // A text that differs isn't compared by position anyway.
        if (!ref || comparableText(coder, source) !== comparableText(ref.judge, ref.source)) return source
        return { ...source, selections: onUnits(source, coder.sourceContents[source.guid] ?? '', lines.get(guid!)!) }
      })
    }
  })
}
