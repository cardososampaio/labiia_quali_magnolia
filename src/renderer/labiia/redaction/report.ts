/**
 * The mask of the report being written. A report's parts are each built from
 * the project by their own code, which asks here whether to hide what is
 * marked. It is set only while the page is put together, in one go, so
 * nothing on screen ever reads it.
 */
import { useDocumentStore } from '../../stores/document-store'
import type { MapElement } from '../../components/Analysis/RelationshipMap/types'
import { MASK } from './mask'
import type { OutputMask } from './output'

let current: OutputMask | null = null

export const reportMask = (): OutputMask | null => current

export function underMask<T>(mask: OutputMask | null, build: () => T): T {
  const before = current
  current = mask
  try {
    return build()
  } finally {
    current = before
  }
}

/** A map's boxes as they may leave: a box of a passage shows its beginning,
 *  cut short, so the whole passage is read to see whether it hides anything. */
export function maskMapElements(mask: OutputMask, elements: readonly MapElement[]): MapElement[] {
  const contents = useDocumentStore.getState().sourceContents
  return elements.map((el) => {
    const out = { ...el, label: mask.free(el.label), snippet: el.snippet === undefined ? undefined : mask.free(el.snippet) }
    const { sourceGuid, startPosition: start, endPosition: end } = el
    if (!sourceGuid) return out
    if (el.pdfRegion && mask.marks(sourceGuid).length) return { ...out, label: MASK, snippet: undefined }
    if (start === undefined || end === undefined || end <= start) return out
    const place = { sourceGuid }
    const passage = Array.from(contents[sourceGuid] ?? '').slice(start, end).join('')
    const shown = mask.text(place, passage, start)
    if (shown === passage && !mask.hides(place, start, end)) return out
    const cut = (length: number): string => Array.from(shown).slice(0, length).join('')
    return { ...out, label: cut(Math.max(40, Array.from(el.label).length)) || MASK, snippet: el.snippet === undefined ? undefined : shown }
  })
}
