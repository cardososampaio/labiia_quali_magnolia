/**
 * System codes: the codes that hold cases and the evidence of records.
 *
 * A person's speech, or the passage that supports a record, is a coded
 * passage like any other, so it is stored, undone, moved when the text is
 * edited and exported by what already does that for codes. The codes that
 * mark them live under two reserved top-level codes, recognised by guid.
 *
 * They are not part of the researcher's analysis: no list of codes, count,
 * query or export of codes may show them unless asked to. Everything that
 * reads codes or codings for an analysis takes them from here, through
 * `analyticCodes` and `analyticSources`; test/renderer/system-codes-leak
 * checks each of those places.
 *
 * Results are kept by the array they came from (the stores replace, never
 * change, their arrays), so filtering again costs nothing, and a project
 * without system codes gets back the very same arrays.
 */
import type { Code, CodeCondition, PlainTextSelection, Query, TextSource } from '../../models/types'

export type SystemFamily = 'cases' | 'records'

/** Fixed, so that the families are recognised whatever their names, and are
 *  the same code in every copy of a project. */
export const SYSTEM_ROOT_GUID: Record<SystemFamily, string> = {
  cases: '1AB11A00-CA5E-4000-8000-000000000001',
  records: '1AB11A00-F1CA-4000-8000-000000000002'
}

const FAMILY_OF_ROOT = new Map<string, SystemFamily>(
  (Object.entries(SYSTEM_ROOT_GUID) as [SystemFamily, string][]).map(([family, guid]) => [guid, family])
)

/** The family whose top-level code this is. */
export function familyOfRoot(codeGuid: string): SystemFamily | null {
  return FAMILY_OF_ROOT.get(codeGuid) ?? null
}

type CodeTree = readonly Code[]

const families = new WeakMap<CodeTree, ReadonlyMap<string, SystemFamily>>()

/** Every system code of a tree (or a flat list of codes with their children), with its family. */
export function systemFamilies(codes: CodeTree): ReadonlyMap<string, SystemFamily> {
  const known = families.get(codes)
  if (known) return known
  const out = new Map<string, SystemFamily>()
  const walk = (list: CodeTree, family: SystemFamily | null) => {
    for (const code of list) {
      const own = family ?? familyOfRoot(code.guid)
      if (own) out.set(code.guid, own)
      if (code.children?.length) walk(code.children, own)
    }
  }
  walk(codes, null)
  families.set(codes, out)
  return out
}

export function familyOf(codeGuid: string, codes: CodeTree): SystemFamily | null {
  return systemFamilies(codes).get(codeGuid) ?? null
}

export function isSystemCode(codeGuid: string, codes: CodeTree): boolean {
  return systemFamilies(codes).has(codeGuid)
}

const analytic = new WeakMap<CodeTree, Code[]>()

/** The researcher's codes: the tree without the system families. */
export function analyticCodes(codes: Code[]): Code[] {
  if (systemFamilies(codes).size === 0) return codes
  const known = analytic.get(codes)
  if (known) return known
  const without = (list: Code[]): Code[] =>
    list.filter((c) => !familyOfRoot(c.guid)).map((c) => {
      const children = c.children?.length ? without(c.children) : c.children
      return children?.length === c.children?.length && children?.every((x, i) => x === c.children[i]) ? c : { ...c, children }
    })
  const out = without(codes)
  analytic.set(codes, out)
  return out
}

/** The codes of one family, without its top-level code. */
export function systemCodes(family: SystemFamily, codes: Code[]): Code[] {
  const root = findCode(codes, SYSTEM_ROOT_GUID[family])
  return root?.children ?? []
}

function findCode(codes: Code[], guid: string): Code | undefined {
  for (const c of codes) {
    if (c.guid === guid) return c
    const found = findCode(c.children ?? [], guid)
    if (found) return found
  }
  return undefined
}

const kept = new WeakMap<ReadonlyMap<string, SystemFamily>, WeakMap<object, unknown>>()

/** `make(key)`, kept while both the codes and `key` stay as they are. */
function keptFor<K extends object, V>(hidden: ReadonlyMap<string, SystemFamily>, key: K, make: () => V): V {
  let byKey = kept.get(hidden)
  if (!byKey) kept.set(hidden, (byKey = new WeakMap()))
  if (!byKey.has(key)) byKey.set(key, make())
  return byKey.get(key) as V
}

/** The passages as the researcher coded them: without the codings of system
 *  codes, and without passages that only those had marked. `keep` lists
 *  system codes that were asked for. */
export function analyticSelections(selections: PlainTextSelection[], codes: CodeTree, keep?: ReadonlySet<string>): PlainTextSelection[] {
  const hidden = systemFamilies(codes)
  if (hidden.size === 0) return selections
  const filter = (): PlainTextSelection[] => {
    let changed = false
    const out: PlainTextSelection[] = []
    for (const sel of selections) {
      const codings = sel.codings.filter((c) => !hidden.has(c.codeGuid) || keep?.has(c.codeGuid))
      if (codings.length === sel.codings.length) { out.push(sel); continue }
      changed = true
      if (codings.length > 0) out.push({ ...sel, codings })
    }
    return changed ? out : selections
  }
  return keep?.size ? filter() : keptFor(hidden, selections, filter)
}

/** The documents with only the researcher's codings (see analyticSelections). */
export function analyticSources<T extends Pick<TextSource, 'selections'>>(sources: T[], codes: CodeTree, keep?: ReadonlySet<string>): T[] {
  const hidden = systemFamilies(codes)
  if (hidden.size === 0) return sources
  const filter = (): T[] => sources.map((s) => {
    const selections = analyticSelections(s.selections, codes, keep)
    return selections === s.selections ? s : { ...s, selections }
  })
  return keep?.size ? filter() : keptFor(hidden, sources, filter)
}

/** The system codes a query names: the only ones it may look at. */
export function systemCodesAskedFor(query: Query, codes: CodeTree): ReadonlySet<string> {
  const asked = new Set<string>()
  const hidden = systemFamilies(codes)
  if (hidden.size === 0) return asked
  const byGuid = new Map<string, Code>()
  const index = (list: CodeTree) => { for (const c of list) { byGuid.set(c.guid, c); index(c.children ?? []) } }
  index(codes)
  const add = (code: Code | undefined, subcodes?: boolean) => {
    if (!code) return
    if (hidden.has(code.guid)) asked.add(code.guid)
    if (subcodes) for (const c of code.children ?? []) add(c, true)
  }
  const visit = (cond: CodeCondition) => {
    switch (cond.type) {
      case 'code': add(byGuid.get(cond.codeGuid), cond.includeSubcodes); break
      case 'any': case 'text': break
      case 'and': case 'or': case 'xor': cond.conditions.forEach(visit); break
      case 'not': visit(cond.condition); break
      default: visit(cond.condition1); visit(cond.condition2)
    }
  }
  visit(query.codeCondition)
  return asked
}
