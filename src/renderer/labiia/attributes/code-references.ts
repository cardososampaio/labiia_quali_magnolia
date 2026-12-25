/**
 * What else goes when a code goes. Characteristics given to a case, the
 * case itself, relations and the mark of sensitive passages all point at a
 * code: when it is deleted they go too, and when it is merged into another
 * they pass to that one. Otherwise they would stay in the project pointing
 * at nothing, and come back wrong if copies of it were merged.
 *
 * Records stay when their code goes: they are work of their own, and their
 * evidence keeps the place and the words of each passage.
 */
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import type { Code } from '../../models/types'
import { editLabiia } from '../state/edit'
import { linkKey, type CaseInfo, type LabiiaData, type Link } from '../state/model'
import { systemFamilies } from '../system-codes'
import { isSingleValued, subjectKeyPointedAt, tagValue, valueKey } from './subjects'

/** Codes were deleted (each with its subcodes). `codes`: the tree before that. */
export function codesDeleted(guids: Iterable<string>, codes: Code[]): void {
  const gone = new Set(guids)
  if (gone.size === 0) return

  const tagStore = useTagStore.getState()
  if (tagStore.tags.some((t) => t.memberCodeGuids?.some((g) => gone.has(g)))) {
    tagStore.setTags(tagStore.tags.map((t) =>
      t.memberCodeGuids?.some((g) => gone.has(g)) ? { ...t, memberCodeGuids: t.memberCodeGuids.filter((g) => !gone.has(g)) } : t))
  }

  // Codings of a deleted case would no longer be known as a case's, and
  // count as the researcher's from then on.
  const families = systemFamilies(codes)
  const system = new Set([...gone].filter((g) => families.has(g)))
  if (system.size > 0) {
    const sources = useDocumentStore.getState().sources
    let changed = false
    const next = sources.map((s) => {
      if (!s.selections.some((sel) => sel.codings.some((c) => system.has(c.codeGuid)))) return s
      changed = true
      return {
        ...s,
        selections: s.selections.flatMap((sel) => {
          const codings = sel.codings.filter((c) => !system.has(c.codeGuid))
          if (codings.length === sel.codings.length) return [sel]
          return codings.length ? [{ ...sel, codings }] : []
        })
      }
    })
    if (changed) useDocumentStore.setState({ sources: next })
  }

  editLabiia((d) => pointingElsewhere(d, (g) => (gone.has(g) ? null : g)))
}

/** Codes were merged into another. `merged`: the codes that no longer exist. */
export function codesMerged(merged: Iterable<string>, target: string): void {
  const from = new Set(merged)
  from.delete(target)
  if (from.size === 0) return
  const tagStore = useTagStore.getState()
  if (tagStore.tags.some((t) => t.memberCodeGuids?.some((g) => from.has(g)))) {
    // Of an attribute that takes one value, the receiving case keeps its own.
    const hasValue = new Map<string, string>()
    for (const t of tagStore.tags) {
      if (t.categoryGuid && t.memberCodeGuids?.includes(target)) hasValue.set(t.categoryGuid, valueKey(tagValue(t)))
    }
    tagStore.setTags(tagStore.tags.map((t) => {
      if (!t.memberCodeGuids?.some((g) => from.has(g))) return t
      const rest = t.memberCodeGuids.filter((g) => !from.has(g))
      const own = t.categoryGuid ? hasValue.get(t.categoryGuid) : undefined
      const refused = !!t.categoryGuid && isSingleValued(t.categoryGuid) && own !== undefined && own !== valueKey(tagValue(t))
      if (!refused && t.categoryGuid && own === undefined) hasValue.set(t.categoryGuid, valueKey(tagValue(t)))
      return { ...t, memberCodeGuids: refused || rest.includes(target) ? rest : [...rest, target] }
    }))
  }
  editLabiia((d) => pointingElsewhere(d, (g) => (from.has(g) ? target : g)))
}

const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])]

/** The state with every code it points at looked up again: `to` gives the
 *  code to point at instead, or null for one that is gone. */
function pointingElsewhere(d: LabiiaData, to: (codeGuid: string) => string | null): Partial<LabiiaData> {
  const out: Partial<LabiiaData> = {}

  if (Object.keys(d.cases).some((g) => to(g) !== g)) {
    const cases: Record<string, CaseInfo> = {}
    // The receiving case first, so that what it says of itself stays.
    const entries = Object.entries(d.cases).sort(([a], [b]) => Number(to(a) !== a) - Number(to(b) !== b))
    for (const [guid, info] of entries) {
      const next = to(guid)
      if (!next) continue
      const there = cases[next]
      const mergedFrom = union(there?.mergedFrom ?? [], info.mergedFrom ?? [])
      cases[next] = {
        ...(there
          ? { ...there, aliases: union(there.aliases, info.aliases), wholeSourceGuids: union(there.wholeSourceGuids, info.wholeSourceGuids) }
          : { ...info, codeGuid: next }),
        ...(mergedFrom.length > 0 ? { mergedFrom } : {})
      }
    }
    out.cases = cases
  }

  // Why a case has no value follows the case; the receiving one keeps its own.
  let meta = d.attributeMeta
  for (const [category, about] of Object.entries(d.attributeMeta)) {
    if (!about.absent) continue
    const moved = Object.entries(about.absent).map(([key, state]) =>
      [key, subjectKeyPointedAt(key, (kind, g) => (kind === 'case' ? to(g) : g)), state] as const)
    if (moved.every(([key, next]) => key === next)) continue
    const absent = Object.fromEntries(moved.flatMap(([key, next, state]) =>
      next && (next === key || !about.absent![next]) ? [[next, state]] : []))
    meta = { ...meta, [category]: { ...about, absent } }
  }
  if (meta !== d.attributeMeta) out.attributeMeta = meta

  if (d.redaction.sensitiveCodeGuids.some((g) => to(g) !== g)) {
    // Passages that were sensitive stay so in the code that received them.
    out.redaction = { ...d.redaction, sensitiveCodeGuids: union([], d.redaction.sensitiveCodeGuids.map(to).filter((g): g is string => !!g)) }
  }

  const moved = (l: Link): boolean => [l.from, l.to].some((e) => e.kind !== 'category' && to(e.guid) !== e.guid)
  if (d.links.some(moved)) {
    const seen = new Set(d.links.filter((l) => !moved(l)).map(linkKey))
    out.links = d.links.flatMap((l) => {
      if (!moved(l)) return [l]
      const end = (e: Link['from']) => (e.kind === 'category' ? e.guid : to(e.guid))
      const from = end(l.from)
      const target = end(l.to)
      // A relation between two codes that became one says nothing.
      if (!from || !target || (from === target && l.from.guid !== l.to.guid)) return []
      const next: Link = { ...l, from: { ...l.from, guid: from }, to: { ...l.to, guid: target } }
      const key = linkKey(next)
      if (seen.has(key)) return []
      seen.add(key)
      return [next]
    })
  }

  if (d.records.some((r) => r.about?.kind === 'case' && to(r.about.codeGuid) !== r.about.codeGuid)) {
    out.records = d.records.map((r) => {
      if (r.about?.kind !== 'case') return r
      const next = to(r.about.codeGuid)
      if (next === r.about.codeGuid) return r
      const { about: _about, ...rest } = r
      return next ? { ...rest, about: { kind: 'case' as const, codeGuid: next } } : rest
    })
  }
  return out
}
