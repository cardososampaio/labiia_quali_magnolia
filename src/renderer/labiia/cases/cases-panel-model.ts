/**
 * What the Cases panel lists: each case with where it is heard and what was
 * said about it. Everything is gathered in one pass over the project's
 * passages and characteristics, never once per case, so a thousand cases
 * cost the same as ten.
 */
import type { PlainTextSelection, QDASet, TagCategory, TextSource } from '../../models/types'
import { foldForSearch } from '../../utils/apply-coding'
import { createValueIndex, cellValue, gridAttributes, type GridLabels } from '../attributes/attribute-grid-model'
import { subjectKey, tagValue } from '../attributes/subjects'
import type { AttributeMeta, CaseRole } from '../state/model'
import { displayValue } from '../tables/grid-model'
import { nameKey, type ProjectCase } from './edit'

export interface CaseUse {
  /** Passages marked as the case's. */
  passages: number
  /** Documents it is heard in: with a passage of it, or its own from beginning to end. */
  documents: Set<string>
}

export type CaseIndex = ReadonlyMap<string, CaseUse>

export function caseIndex(
  sources: readonly Pick<TextSource, 'guid' | 'selections'>[],
  cases: readonly Pick<ProjectCase, 'codeGuid' | 'wholeSourceGuids'>[]
): CaseIndex {
  const out = new Map<string, CaseUse>(cases.map((c) => [c.codeGuid, { passages: 0, documents: new Set<string>() }]))
  if (out.size === 0) return out
  const there = new Set<string>()
  for (const source of sources) {
    there.add(source.guid)
    for (const selection of source.selections) {
      for (const coding of selection.codings) {
        const use = out.get(coding.codeGuid)
        if (!use) continue
        use.passages++
        use.documents.add(source.guid)
      }
    }
  }
  for (const c of cases) {
    for (const g of c.wholeSourceGuids) if (there.has(g)) out.get(c.codeGuid)!.documents.add(g)
  }
  return out
}

export interface CaseTraits {
  /** The values side by side, for the row. */
  summary: string
  /** "Attribute: value" lines, for the tooltip. */
  detail: string
}

const NO_TRAITS: CaseTraits = { summary: '', detail: '' }

/** The characteristics of each case, written as the attribute grid writes them. */
export function createTraits(): (
  caseGuids: readonly string[],
  tags: readonly QDASet[],
  categories: readonly TagCategory[],
  meta: Readonly<Record<string, AttributeMeta>>,
  labels: GridLabels
) => (guid: string) => CaseTraits {
  const indexOf = createValueIndex()
  return (caseGuids, tags, categories, meta, labels) => {
    const attributes = gridAttributes(categories, meta, indexOf(tags), 'case')
    // Characteristics of no attribute have no column in the grid, but were given all the same.
    const loose = new Map<string, string[]>()
    for (const tag of tags) {
      if (tag.categoryGuid) continue
      for (const g of tag.memberCodeGuids ?? []) {
        const values = loose.get(g)
        if (values) values.push(tagValue(tag))
        else loose.set(g, [tagValue(tag)])
      }
    }
    const out = new Map<string, CaseTraits>()
    for (const guid of caseGuids) {
      const key = subjectKey({ kind: 'case', codeGuid: guid })
      const values: string[] = []
      const lines: string[] = []
      for (const a of attributes) {
        const value = cellValue(a, key, labels)
        if (value === null) continue
        const shown = displayValue(value, a.type === 'numeric' ? 'number' : a.type === 'date' ? 'date' : 'text')
        // "Yes" alone says nothing of what it answers.
        values.push(a.boolean ? `${a.name}: ${shown}` : shown)
        lines.push(`${a.name}: ${shown}`)
      }
      for (const value of loose.get(guid) ?? []) {
        values.push(value)
        lines.push(value)
      }
      if (values.length) out.set(guid, { summary: values.join(' · '), detail: lines.join('\n') })
    }
    return (guid) => out.get(guid) ?? NO_TRAITS
  }
}

/** The cases that share their name with another, by name key: probably one person twice. */
export function homonyms(cases: readonly Pick<ProjectCase, 'codeGuid' | 'name'>[]): Map<string, string[]> {
  const byName = new Map<string, string[]>()
  for (const c of cases) {
    const key = nameKey(c.name)
    const same = byName.get(key)
    if (same) same.push(c.codeGuid)
    else byName.set(key, [c.codeGuid])
  }
  const out = new Map<string, string[]>()
  for (const same of byName.values()) {
    if (same.length > 1) for (const g of same) out.set(g, same)
  }
  return out
}

export type CaseSort = 'name' | 'passages' | 'documents'

export function listedCases(
  cases: readonly ProjectCase[],
  index: CaseIndex,
  opts: { search: string; role: CaseRole | 'all'; sort: CaseSort; locale: string }
): ProjectCase[] {
  const sought = foldForSearch(opts.search.trim())
  const found = cases.filter((c) =>
    (opts.role === 'all' || c.role === opts.role) &&
    (!sought || [c.name, ...c.aliases].some((n) => foldForSearch(n).includes(sought))))
  const collator = new Intl.Collator(opts.locale, { numeric: true, sensitivity: 'base' })
  const byName = (a: ProjectCase, b: ProjectCase): number => collator.compare(a.name, b.name)
  if (opts.sort === 'name') return found.sort(byName)
  const count = (c: ProjectCase): number => {
    const use = index.get(c.codeGuid)
    return !use ? 0 : opts.sort === 'passages' ? use.passages : use.documents.size
  }
  return found.sort((a, b) => count(b) - count(a) || byName(a, b))
}

/** What deleting these cases leaves without one. */
export function lostWith(guids: readonly string[], index: CaseIndex): { passages: number; documents: number } {
  let passages = 0
  const documents = new Set<string>()
  for (const g of guids) {
    const use = index.get(g)
    if (!use) continue
    passages += use.passages
    for (const d of use.documents) documents.add(d)
  }
  return { passages, documents: documents.size }
}

/** The documents that are of some of these cases from beginning to end, in the project's order. */
export function wholeDocumentsOf<T extends Pick<TextSource, 'guid'>>(
  guids: readonly string[],
  cases: readonly Pick<ProjectCase, 'codeGuid' | 'wholeSourceGuids'>[],
  sources: readonly T[]
): T[] {
  const chosen = new Set(guids)
  const whole = new Set(cases.filter((c) => chosen.has(c.codeGuid)).flatMap((c) => c.wholeSourceGuids))
  return sources.filter((s) => whole.has(s.guid))
}

/** Passages of the current selection in a document that can be said to be someone's. */
export function speechTurns(
  selection: { kind: string; startCp?: number; endCp?: number; selectedText?: string; cells?: { respondentId: string; questionId: string; start: number; end: number; selectedText: string }[] } | null
): { start: number; end: number; text: string; cell?: PlainTextSelection['surveyCell'] }[] {
  if (selection?.kind === 'text') {
    return [{ start: selection.startCp!, end: selection.endCp!, text: selection.selectedText ?? '' }]
  }
  if (selection?.kind === 'survey-cell') {
    return (selection.cells ?? []).map((c) => ({
      start: c.start, end: c.end, text: c.selectedText, cell: { respondentId: c.respondentId, questionId: c.questionId }
    }))
  }
  return []
}
