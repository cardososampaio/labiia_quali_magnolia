/** What importing, updating and converting share when they give attributes. */
import type { TagCategoryType } from '../../models/types'
import { useProjectStore } from '../../stores/project-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useTagStore } from '../../stores/tag-store'
import { valueKey } from '../attributes/subjects'
import { editLabiia } from '../state/edit'

/** False, saying why, when the project is open for reading only: a change
 *  would be on screen and never saved. */
export function canEditProject(): boolean {
  const project = useProjectStore.getState()
  if (project.newerFormat) {
    useProjectStore.setState({ newerFormatNotice: true })
    return false
  }
  const marker = project.checkoutMarker
  if (marker && marker.userName !== usePreferencesStore.getState().userName.trim()) {
    project.promptCheckoutConflict()
    return false
  }
  return true
}

export interface WantedAttribute {
  name: string
  type: TagCategoryType
  cardinality: 'one' | 'many'
  /** How yes and no are written, for a checkbox. */
  boolean?: { yes?: string; no?: string }
}

/** The guid of each attribute, found by name or made. What an attribute the
 *  project already had means is left as it was. */
export function ensureAttributes(wanted: readonly WantedAttribute[]): string[] {
  const byName = new Map(useTagStore.getState().categories.map((c) => [valueKey(c.name), c.guid]))
  const meta: Record<string, { cardinality: 'one' | 'many'; display?: 'boolean'; trueOption?: string }> = {}
  const guids = wanted.map((a) => {
    const found = byName.get(valueKey(a.name))
    if (found) return found
    const options = a.boolean ? [a.boolean.yes, a.boolean.no].filter((v): v is string => !!v) : undefined
    const guid = useTagStore.getState().createCategory(a.name, a.type, a.type === 'list' ? options ?? [] : undefined)
    byName.set(valueKey(a.name), guid)
    meta[guid] = {
      cardinality: a.cardinality,
      ...(a.boolean?.yes && a.boolean.no ? { display: 'boolean' as const, trueOption: a.boolean.yes } : {})
    }
    return guid
  })
  if (Object.keys(meta).length > 0) editLabiia((d) => ({ attributeMeta: { ...d.attributeMeta, ...meta } }))
  return guids
}
