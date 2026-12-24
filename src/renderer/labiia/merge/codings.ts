import type { CodingInstance, CodingsDiffItem } from '../../utils/project-diff'
import type { Code, Coding, PlainTextSelection } from '../../models/types'
import { anchorKey } from '../../utils/project-diff'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { generateGuid } from '../../utils/guid'
import { systemFamilies } from '../system-codes'

/**
 * The codings to offer for review, without the evidence of records: that
 * comes with its record (see state-apply.ts). Listed again as codings it
 * would read as research coding, and ticked alone it would point at a record
 * type this copy may not have.
 */
export function withoutRecordEvidence(codings: CodingsDiffItem[], mine: Code[], theirs: Code[]): CodingsDiffItem[] {
  const evidence = new Set([...systemFamilies(mine), ...systemFamilies(theirs)].filter(([, family]) => family === 'records').map(([guid]) => guid))
  if (evidence.size === 0) return codings
  const research = <T extends { coding: Coding }>(list: T[]): T[] => list.filter((x) => !evidence.has(x.coding.codeGuid))
  return codings.flatMap((item) => {
    if (item.coarse) return [item]
    const onlyMine = research(item.onlyMine ?? [])
    const onlyTheirs = research(item.onlyTheirs ?? [])
    return onlyMine.length || onlyTheirs.length ? [{ ...item, onlyMine, onlyTheirs }] : []
  })
}

/**
 * Adds another copy's codings to the documents both have, in one change to
 * the project however many they are.
 *
 * A passage coded here at the same place gets the coding; otherwise the
 * passage comes as it is there: with its times (a stretch of video has no
 * other place), who made it and when. It keeps its identifier too, which
 * records use to point at their evidence, unless something here has it.
 */
export function addCodingsFromCopy(adds: { sourceGuid: string; instance: CodingInstance }[]): void {
  if (adds.length === 0) return
  const bySource = new Map<string, CodingInstance[]>()
  for (const { sourceGuid, instance } of adds) bySource.set(sourceGuid, [...(bySource.get(sourceGuid) ?? []), instance])

  const { sources } = useDocumentStore.getState()
  const taken = new Set(sources.flatMap((s) => s.selections.flatMap((sel) => [sel.guid, ...sel.codings.map((c) => c.guid)])))
  const free = (guid: string | undefined): string => {
    const out = guid && !taken.has(guid) ? guid : generateGuid()
    taken.add(out)
    return out
  }
  useDocumentStore.setState({
    sources: sources.map((source) => {
      const incoming = bySource.get(source.guid)
      if (!incoming) return source
      const selections: PlainTextSelection[] = [...source.selections]
      const at = new Map(selections.map((sel, i) => [anchorKey(sel), i]))
      for (const { selection, coding } of incoming) {
        const key = anchorKey(selection)
        let i = at.get(key)
        if (i === undefined) {
          i = selections.push({ ...selection, guid: free(selection.guid), codings: [] }) - 1
          at.set(key, i)
        }
        const sel = selections[i]
        // A passage has a code once.
        if (sel.codings.some((c) => c.codeGuid === coding.codeGuid)) continue
        const added: Coding = { ...coding, guid: free(coding.guid) }
        selections[i] = { ...sel, codings: [...sel.codings, added] }
      }
      return { ...source, selections }
    })
  })
  useProjectStore.getState().markDirty()
}
