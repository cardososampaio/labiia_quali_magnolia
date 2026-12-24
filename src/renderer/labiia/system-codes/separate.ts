/**
 * Keeping the researcher's coding apart from the speech of a case and the
 * evidence of a record that sit on the very same passage, before the
 * researcher moves or resizes it.
 */
import type { Code, PlainTextSelection } from '../../models/types'
import { generateGuid } from '../../utils/guid'
import { useLabiiaState } from '../state/store'
import { systemFamilies } from './index'

/**
 * A passage that is the researcher's and also a system one becomes two at the
 * same place, so that what was not asked to move stays. The researcher's part
 * keeps the guid, which memos and whoever is resizing it hold; records that
 * held the passage as evidence are pointed at the part that keeps their mark.
 */
export function separateSystem(selections: PlainTextSelection[], selectionGuid: string, codes: Code[]): PlainTextSelection[] {
  const hidden = systemFamilies(codes)
  if (hidden.size === 0) return selections
  const at = selections.findIndex((s) => s.guid === selectionGuid)
  if (at < 0) return selections
  const selection = selections[at]
  const system = selection.codings.filter((c) => hidden.has(c.codeGuid))
  if (system.length === 0 || system.length === selection.codings.length) return selections
  const out = [...selections]
  out[at] = { ...selection, codings: selection.codings.filter((c) => !hidden.has(c.codeGuid)) }
  const guid = generateGuid()
  out.push({ ...selection, guid, codings: system })
  pointEvidenceAt(selectionGuid, guid, new Set(system.map((c) => c.codeGuid)))
  return out
}

/** The same change for Undo as the split itself: both happen at once. */
function pointEvidenceAt(from: string, to: string, codeGuids: ReadonlySet<string>): void {
  const { data } = useLabiiaState.getState()
  const types = new Set(data.recordTypes.filter((t) => codeGuids.has(t.codeGuid)).map((t) => t.guid))
  if (types.size === 0) return
  let changed = false
  const records = data.records.map((r) => {
    if (!types.has(r.typeGuid) || !r.evidence.some((e) => e.selectionGuid === from)) return r
    changed = true
    return { ...r, evidence: r.evidence.map((e) => (e.selectionGuid === from ? { ...e, selectionGuid: to } : e)) }
  })
  if (changed) useLabiiaState.setState({ data: { ...data, records } })
}
