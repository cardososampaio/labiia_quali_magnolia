/**
 * Writing the reconciliation's decisions into the open project: all of them
 * in one change (one Undo), with an entry in the history for each. The
 * history names the code, the document and how many codings changed, never
 * the words of the passage.
 */
import { useMemo } from 'react'
import type { Code } from '../../models/types'
import type { CoderProject, MatchedCode } from '../../components/Analysis/intercoder/intercoder-model'
import { matchCodes } from '../../components/Analysis/intercoder/intercoder-model'
import { openProjectCoder } from '../../components/Analysis/intercoder/load-coders'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { generateGuid } from '../../utils/guid'
import { editRefused, recordEvents } from '../state/edit'
import { analyticCodes } from '../system-codes'
import type { Divergence } from './divergences'
import { codersOf, finalsFor, rewriteSelections, targetFinder, type Choice, type SourceOp } from './reconcile'

/** The open project as a coder, taken again when what it has changes. */
export function useOpenCoder(): CoderProject {
  const sources = useDocumentStore((s) => s.sources)
  const contents = useDocumentStore((s) => s.sourceContents)
  const codes = useCodeStore((s) => s.codes)
  // openProjectCoder reads the stores itself; these say when it must again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => openProjectCoder(), [sources, contents, codes])
}

export interface Decided {
  divergence: Divergence
  choice: Choice
  justification: string
}

export interface Applied {
  /** The ids of the divergences whose decision is now in the project. */
  applied: string[]
  blocked: number
  codesMade: string[]
}

/** The code and those above it, as a coder's project has them. */
function lineage(code: MatchedCode, coders: readonly CoderProject[]): Code[] {
  for (const p of coders) {
    const guid = code.members[p.id]
    if (!guid) continue
    const walk = (list: Code[], above: Code[]): Code[] | null => {
      for (const c of list) {
        const here = [...above, c]
        if (c.guid === guid) return here
        const found = walk(c.children ?? [], here)
        if (found) return found
      }
      return null
    }
    const found = walk(p.codes, [])
    if (found) return found
  }
  return []
}

/** The open project's code standing for this one, made with its parents
 *  where they are missing. */
function makeCode(code: MatchedCode, coders: readonly CoderProject[], made: string[]): string | null {
  let parent: string | undefined
  for (const theirs of lineage(code, coders)) {
    const tree = analyticCodes(useCodeStore.getState().codes)
    const siblings = parent ? useCodeStore.getState().findCode(parent)?.children ?? [] : tree
    const found = siblings.find((c) => c.guid === theirs.guid) ?? siblings.find((c) => c.name === theirs.name)
    if (found) { parent = found.guid; continue }
    parent = useCodeStore.getState().addCode(theirs.name, theirs.color ?? '#888888', parent)
    if (theirs.description) useCodeStore.getState().setCodeDescription(parent, theirs.description)
    made.push(theirs.name)
  }
  return parent ?? null
}

/**
 * Applies the decisions. Those about documents the open project doesn't have
 * with the same text, or about codes it lacks when they are not to be made,
 * are left out and counted. null when the project can't be changed.
 */
export function applyDecisions(
  decided: readonly Decided[], coders: readonly CoderProject[], open: CoderProject, createCodes: boolean
): Applied | null {
  if (decided.length === 0 || editRefused()) return null
  const find = targetFinder(open, matchCodes([open]), coders)
  const result: Applied = { applied: [], blocked: 0, codesMade: [] }
  const made = new Map<MatchedCode, string | null>()
  const bySource = new Map<string, { item: Decided; op: SourceOp | null }[]>()

  for (const item of decided) {
    const { divergence: d, choice } = item
    const target = find(d)
    const finals = finalsFor(d, choice)
    if (!target.sourceGuid || !finals) { result.blocked++; continue }
    let code = target.codeGuid
    // Removing a code the project doesn't have leaves nothing to write.
    if (!code && finals.length > 0) {
      if (!createCodes) { result.blocked++; continue }
      if (!made.has(d.code)) made.set(d.code, makeCode(d.code, coders, result.codesMade))
      code = made.get(d.code)!
      if (!code) { result.blocked++; continue }
    }
    let list = bySource.get(target.sourceGuid)
    if (!list) bySource.set(target.sourceGuid, (list = []))
    list.push({ item, op: code ? { codeGuid: code, place: d, finals } : null })
  }

  const { sources, sourceContents } = useDocumentStore.getState()
  const make = { guid: generateGuid, user: useProjectStore.getState().creatingUserGUID, now: new Date().toISOString() }
  const events: Parameters<typeof recordEvents>[0][number][] = []
  const next = sources.map((source) => {
    const list = bySource.get(source.guid)
    if (!list) return source
    const ops = list.flatMap((x) => (x.op ? [x.op] : []))
    const { selections, changes } = rewriteSelections(source, sourceContents[source.guid] ?? '', ops, make)
    let k = 0
    for (const { item, op } of list) {
      const { divergence: d, choice, justification } = item
      const change = op ? changes[k++] : { added: 0, removed: 0 }
      result.applied.push(d.id)
      events.push({
        scope: 'reconcile',
        action: choice.kind === 'coder' ? 'keep' : choice.kind,
        target: { guid: source.guid, name: `${d.code.path} · ${source.name}` },
        counts: { passages: 1, added: change.added, removed: change.removed, coders: codersOf(d).length },
        ...(choice.kind === 'coder' ? { after: coders[choice.coder].label } : {}),
        ...(justification.trim() ? { justification: justification.trim() } : {})
      })
    }
    return selections === source.selections ? source : { ...source, selections }
  })
  if (next.some((s, i) => s !== sources[i])) {
    useDocumentStore.setState({ sources: next })
    useProjectStore.getState().markDirty()
  }
  recordEvents(events)
  return result
}
