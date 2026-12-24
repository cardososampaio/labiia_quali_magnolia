/**
 * A query made by clicking a number limits documents to some cases' speech
 * without any graph. Opened in the Query Builder, that limit has to become
 * boxes, or saving it there would widen the query to everyone's speech.
 */
import type { DConn, DNode } from '../../utils/document-graph'
import { speakersByDocument, type CaseScope } from './scope'
import type { CaseNames } from './describe'
import { wiredCaseBoxes } from './describe'

export interface ScopeParts {
  /** Documents read whole. */
  whole: string[]
  /** Documents where only these cases count. */
  only?: { documents: string[]; cases: string[] }
  /** Documents read whole but for what these cases say. */
  without?: { documents: string[]; cases: string[] }
}

export function scopeParts(sourceGuids: readonly string[], scope: CaseScope, labiia: CaseNames | undefined): ScopeParts {
  const heard = speakersByDocument(labiia)
  const whole: string[] = []
  const only = { documents: [] as string[], cases: new Set<string>() }
  const without = { documents: [] as string[], cases: new Set<string>() }
  for (const guid of sourceGuids.length ? sourceGuids : Object.keys(scope)) {
    const limit = scope[guid]
    if (!limit) whole.push(guid)
    else if (!limit.rest) {
      only.documents.push(guid)
      for (const c of limit.cases) only.cases.add(c)
    } else {
      without.documents.push(guid)
      const kept = new Set(limit.cases)
      for (const c of heard.get(guid)?.cases ?? []) if (!kept.has(c)) without.cases.add(c)
    }
  }
  const part = (p: typeof only) => (p.documents.length ? { documents: p.documents, cases: [...p.cases] } : undefined)
  return { whole, only: part(only), without: part(without) }
}

/** What the wired Case boxes choose and how they are combined, without where
 *  they sit: two filters with the same documents and different keys count
 *  different speech. Undefined when no Case box is wired. */
export function caseChoiceKey(graph: { nodes: DNode[]; conns: DConn[] } | undefined): string | undefined {
  if (!graph || wiredCaseBoxes(graph).length === 0) return undefined
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const visited = new Set<string>()
  const walk = (id: string): string => {
    const n = visited.has(id) ? undefined : nodes.get(id)
    visited.add(id)
    if (!n) return ''
    if (n.kind === 'case') {
      const mode = n.caseMode ?? 'cases'
      const choice = mode === 'cases' ? [...(n.caseGuids ?? [])].sort()
        : mode === 'attribute' ? [n.tagCategoryGuid, n.tagGuid, n.tagGuid2, n.betweenMode, n.rangeFrom, n.rangeTo] : []
      return `${mode}${JSON.stringify(choice)}`
    }
    // Other boxes change which documents there are, which is compared already.
    if (n.kind !== 'setOp') return 'D'
    const inputs = graph.conns.filter((c) => c.to === id).sort((a, b) => a.toPort - b.toPort)
    return `(${JSON.stringify(n.setOps ?? [])}${inputs.map((c) => walk(c.from)).join(',')})`
  }
  const result = graph.nodes.find((n) => n.kind === 'result')!
  return walk(graph.conns.find((c) => c.to === result.id)!.from)
}
