/**
 * The Case box of the Document Selector: cases chosen by name, by their part
 * in the conversation or by a characteristic.
 *
 * A box of cases gives documents, and in each only what those cases say. The
 * operations between boxes work on both: "women's speech" and "speech in
 * interviews of 2024" leave what women say in those interviews, and "every
 * document" minus "the moderators" leaves every document without what they
 * say in it.
 */
import type { DConn, DNode, SetOp } from '../../utils/document-graph'
import type { LabiiaAnalysisData } from '../system-codes/analysis-data'
import { bothLimits, eitherLimit, fullLimit, limitWithout, speakersByDocument, type CaseLimit, type CaseScope } from './scope'

/** How a Case box chooses. */
export type CaseMode = 'cases' | 'participants' | 'moderators' | 'attribute'

export function hasCaseBox(nodes: readonly DNode[]): boolean {
  return nodes.some((n) => n.kind === 'case')
}

interface Resolver {
  nodes: DNode[]
  conns: DConn[]
  labiia: LabiiaAnalysisData | undefined
  /** Every document of the project. */
  all: ReadonlySet<string>
  /** The documents of any other box. */
  documents: (node: DNode) => Set<string>
  /** The cases whose characteristics match, for a box that chooses by attribute. */
  casesByAttribute: (node: DNode) => Set<string>
}

/** The cases a box chooses. */
export function casesOfBox(node: DNode, labiia: LabiiaAnalysisData | undefined, byAttribute: (node: DNode) => Set<string>): Set<string> {
  const cases = labiia?.cases ?? []
  switch (node.caseMode ?? 'cases') {
    case 'cases': {
      const there = new Set(cases.map((c) => c.codeGuid))
      return new Set((node.caseGuids ?? []).filter((g) => there.has(g)))
    }
    case 'participants': return new Set(cases.filter((c) => c.role === 'participant').map((c) => c.codeGuid))
    case 'moderators': return new Set(cases.filter((c) => c.role === 'moderator').map((c) => c.codeGuid))
    case 'attribute': return byAttribute(node)
  }
}

/** Each document that comes out of a box, with what of it counts. */
export function resolveCaseGraph(boxId: string, r: Resolver): Map<string, CaseLimit> {
  const speakers = speakersByDocument(r.labiia)
  const visited = new Set<string>()

  const walk = (id: string): Map<string, CaseLimit> => {
    const node = visited.has(id) ? undefined : r.nodes.find((n) => n.id === id)
    visited.add(id)
    if (!node) return new Map()
    if (node.kind === 'case') {
      const chosen = casesOfBox(node, r.labiia, r.casesByAttribute)
      const out = new Map<string, CaseLimit>()
      for (const [guid, who] of speakers) {
        const cases = [...who.cases].filter((c) => chosen.has(c))
        if (cases.length > 0 && r.all.has(guid)) out.set(guid, { cases, ...(who.owners.length ? { owners: [...who.owners] } : {}) })
      }
      return out
    }
    if (node.kind !== 'setOp') return new Map([...r.documents(node)].map((g) => [g, fullLimit(speakers.get(g))]))

    const inputs = r.conns.filter((c) => c.to === id).sort((a, b) => a.toPort - b.toPort).map((c) => walk(c.from))
    const ops = node.setOps ?? ['union']
    let result = inputs[0] ?? new Map<string, CaseLimit>()
    for (let i = 0; i < ops.length && i + 1 < inputs.length; i++) result = combine(result, inputs[i + 1], ops[i] ?? 'union')
    return result
  }
  return walk(boxId)
}

function combine(a: Map<string, CaseLimit>, b: Map<string, CaseLimit>, op: SetOp): Map<string, CaseLimit> {
  const out = new Map<string, CaseLimit>()
  const keep = (guid: string, limit: CaseLimit): void => { if (limit.cases.length > 0 || limit.rest) out.set(guid, limit) }
  for (const [guid, limit] of a) {
    const other = b.get(guid)
    if (op === 'intersect') { if (other) keep(guid, bothLimits(limit, other)) }
    else if (!other) out.set(guid, limit)
    else keep(guid, op === 'union' ? eitherLimit(limit, other) : limitWithout(limit, other))
  }
  if (op === 'union') for (const [guid, limit] of b) if (!a.has(guid)) out.set(guid, limit)
  return out
}

/** The documents that count only in part. */
export function scopeOfGraph(limits: Map<string, CaseLimit>, labiia: LabiiaAnalysisData | undefined): CaseScope | undefined {
  const speakers = speakersByDocument(labiia)
  const scope: CaseScope = {}
  for (const [guid, limit] of limits) {
    const full = fullLimit(speakers.get(guid))
    if (!!limit.rest === !!full.rest && limit.cases.length === full.cases.length) continue
    scope[guid] = limit
  }
  return Object.keys(scope).length > 0 ? scope : undefined
}
