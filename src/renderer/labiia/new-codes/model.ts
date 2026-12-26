/**
 * New codes per document: the documents in the order each was first coded,
 * and how many codes were used for the first time in each. It shows the order
 * in which the work was done, not whether the material is saturated.
 *
 * A code belongs to the document of its oldest coding. Subcodes count as
 * codes of their own; a code that only groups others, never applied itself,
 * doesn't count. Codings without a date (from other programs) come after
 * every dated one: their documents go to the end, marked.
 */
import type { AnalysisInitData } from '../../models/types'

export interface NewCode {
  guid: string
  /** With the codes above it, so two subcodes of the same name are told apart. */
  name: string
}

export interface NewCodesRow {
  /** 1-based place in the sequence. */
  position: number
  sourceGuid: string
  name: string
  /** ISO, or null when none of its codings has a date. */
  firstCodedAt: string | null
  newCodes: NewCode[]
  /** Codes used up to and including this document. */
  total: number
}

export interface NewCodesResult {
  rows: NewCodesRow[]
  codeCount: number
  undatedDocuments: number
  /** Documents of the selection with no coding: not in the sequence. */
  uncodedDocuments: number
}

type Data = Pick<AnalysisInitData, 'codes' | 'sources' | 'sourceSelections'>

const PATH = ' › '

export function codePaths(codes: Data['codes']): Map<string, string> {
  const byGuid = new Map(codes.map((c) => [c.guid, c]))
  const paths = new Map<string, string>()
  const pathOf = (guid: string, seen: Set<string>): string => {
    const known = paths.get(guid)
    if (known !== undefined) return known
    const code = byGuid.get(guid)!
    const parent = code.parentGuid
    seen.add(guid)
    const path = parent && byGuid.has(parent) && !seen.has(parent) ? `${pathOf(parent, seen)}${PATH}${code.name}` : code.name
    paths.set(guid, path)
    return path
  }
  for (const c of codes) pathOf(c.guid, new Set())
  return paths
}

export function computeNewCodes(data: Data, sourceGuids: readonly string[], locale?: string): NewCodesResult {
  const paths = codePaths(data.codes)
  const names = new Map(data.sources.map((s) => [s.guid, s.name]))
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true })

  let uncodedDocuments = 0
  const documents: { guid: string; name: string; first: number; codes: Map<string, number> }[] = []
  for (const guid of sourceGuids) {
    // Each code's oldest coding here; Infinity when none has a date.
    const codes = new Map<string, number>()
    let first = Infinity
    for (const selection of data.sourceSelections[guid] ?? []) {
      for (const coding of selection.codings) {
        if (!paths.has(coding.codeGuid)) continue
        const read = coding.creationDateTime ? Date.parse(coding.creationDateTime) : NaN
        const at = Number.isNaN(read) ? Infinity : read
        first = Math.min(first, at)
        codes.set(coding.codeGuid, Math.min(at, codes.get(coding.codeGuid) ?? Infinity))
      }
    }
    if (codes.size === 0) uncodedDocuments += 1
    else documents.push({ guid, name: names.get(guid) ?? guid, first, codes })
  }
  // Infinity - Infinity is NaN, which falls through to the name.
  documents.sort((a, b) => (a.first - b.first || 0) || collator.compare(a.name, b.name) || a.guid.localeCompare(b.guid))

  // The document where each code was first applied.
  const home = new Map<string, { document: number; at: number }>()
  documents.forEach((doc, i) => {
    for (const [code, at] of doc.codes) {
      const known = home.get(code)
      if (!known || at < known.at) home.set(code, { document: i, at })
    }
  })
  const arrivals = documents.map(() => [] as { guid: string; at: number }[])
  for (const [guid, { document, at }] of home) arrivals[document].push({ guid, at })

  let total = 0
  const rows = documents.map((doc, i): NewCodesRow => {
    const newCodes = arrivals[i]
      .sort((a, b) => (a.at - b.at || 0) || collator.compare(paths.get(a.guid)!, paths.get(b.guid)!))
      .map(({ guid }) => ({ guid, name: paths.get(guid)! }))
    total += newCodes.length
    return {
      position: i + 1,
      sourceGuid: doc.guid,
      name: doc.name,
      firstCodedAt: doc.first === Infinity ? null : new Date(doc.first).toISOString(),
      newCodes,
      total
    }
  })
  return { rows, codeCount: total, undatedDocuments: rows.filter((r) => r.firstCodedAt === null).length, uncodedDocuments }
}
