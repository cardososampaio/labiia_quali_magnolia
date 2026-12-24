/**
 * Relations between codes, cases and attributes: what one is to the other,
 * said once for the whole project. The same relation shows in the panel of
 * the code and in every map that draws it. Each function that changes them
 * is one operation: one Undo, one entry in the history.
 */
import { t } from '../../i18n'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useCodeStore } from '../../stores/code-store'
import { useTagStore } from '../../stores/tag-store'
import { generateGuid } from '../../utils/guid'
import { editLabiia, editRefused, recordEvent } from '../state/edit'
import { linkKey, type EvidenceRef, type LabiiaData, type Link, type LinkEnd, type LinkType } from '../state/model'
import { labiiaData } from '../state/store'

type ReadyKey = NonNullable<LinkType['key']>

/** The ready-made types have the same guid in every project, so relations of
 *  two copies of one, or of two projects, are recognised as the same. */
export const READY_LINK_TYPES: readonly LinkType[] = ([
  ['associated', 'symmetric'], ['partOf', 'directed'], ['causes', 'directed'], ['contradicts', 'symmetric'], ['isA', 'directed'], ['propertyOf', 'directed']
] as const).map(([key, direction], i) => ({ guid: `1AB11A00-11CC-4000-8000-00000000000${i + 1}`, key, direction }))

const READY = new Map(READY_LINK_TYPES.map((x) => [x.guid, x]))

/** The types that can be chosen: the ready-made ones, then the project's own. */
export const linkTypes = (data: LabiiaData = labiiaData()): LinkType[] => [...READY_LINK_TYPES, ...data.linkTypes.filter((x) => !READY.has(x.guid))]

export function linkTypeOf(guid: string, data: LabiiaData = labiiaData()): LinkType | undefined {
  return READY.get(guid) ?? data.linkTypes.find((x) => x.guid === guid)
}

const readyName = (key: ReadyKey): string => t(`labiia.links.types.${key}`)

/** The name as shown: ready-made types in the interface's language, the others as written. */
export const linkTypeName = (type: LinkType | undefined): string => (type?.key ? readyName(type.key) : type?.name ?? '')

/** The name of what a relation joins; empty when it is gone. */
export function endName(end: LinkEnd): string {
  return end.kind === 'category'
    ? useTagStore.getState().categories.find((c) => c.guid === end.guid)?.name ?? ''
    : useCodeStore.getState().findCode(end.guid)?.name ?? ''
}

const sameEnd = (a: LinkEnd, b: LinkEnd): boolean => a.kind === b.kind && a.guid === b.guid

/** The relations of a code, case or attribute, in the order they were made. */
export const linksOf = (end: LinkEnd, data: LabiiaData = labiiaData()): Link[] => data.links.filter((l) => sameEnd(l.from, end) || sameEnd(l.to, end))

/** "A", type, "B" in the reading order of the relation. */
export const linkText = (l: Link): string => `${endName(l.from)} · ${linkTypeName(linkTypeOf(l.typeGuid))} · ${endName(l.to)}`

/** The relation already there that says the same: of a type without
 *  direction, whichever way round. */
export function existingLink(typeGuid: string, from: LinkEnd, to: LinkEnd, data: LabiiaData = labiiaData()): Link | undefined {
  const both = linkTypeOf(typeGuid, data)?.direction !== 'directed'
  return data.links.find((l) => l.typeGuid === typeGuid && ((sameEnd(l.from, from) && sameEnd(l.to, to)) || (both && sameEnd(l.from, to) && sameEnd(l.to, from))))
}

export interface LinkDraft { typeGuid: string; from: LinkEnd; to: LinkEnd; comment?: string; evidence?: EvidenceRef }

/** The relation's guid: a new one, or the one that already said it. Null when it can't be made. */
export function createLink(draft: LinkDraft): string | null {
  if (sameEnd(draft.from, draft.to) || !linkTypeOf(draft.typeGuid)) return null
  const known = existingLink(draft.typeGuid, draft.from, draft.to)
  if (known) return known.guid
  if (editRefused()) return null
  const createdBy = usePreferencesStore.getState().userName.trim()
  const comment = draft.comment?.trim()
  const link: Link = {
    guid: generateGuid(), typeGuid: draft.typeGuid, from: draft.from, to: draft.to, ...(comment ? { comment } : {}),
    ...(draft.evidence ? { evidence: draft.evidence } : {}), ...(createdBy ? { createdBy } : {}), createdAt: new Date().toISOString()
  }
  editLabiia(({ links }) => ({ links: [...links, link] }))
  recordEvent({ scope: 'link', action: 'create', target: { guid: link.guid, name: linkText(link) } })
  return link.guid
}

/** Changes a relation. One that would repeat another is refused: returns false. */
export function updateLink(guid: string, to: Partial<LinkDraft>): boolean {
  const before = labiiaData().links.find((l) => l.guid === guid)
  if (!before) return false
  const { comment: _comment, ...rest } = before
  const comment = (to.comment ?? before.comment ?? '').trim()
  const next: Link = { ...rest, ...to, ...(comment ? { comment } : { comment: undefined }) }
  if (!comment) delete next.comment
  if (JSON.stringify(next) === JSON.stringify(before)) return true
  const other = existingLink(next.typeGuid, next.from, next.to)
  if ((other && other.guid !== guid) || sameEnd(next.from, next.to) || editRefused()) return false
  const was = linkText(before)
  editLabiia(({ links }) => ({ links: links.map((l) => (l.guid === guid ? next : l)) }))
  const now = linkText(next)
  recordEvent({ scope: 'link', action: 'properties', target: { guid, name: now }, ...(linkKey(before) !== linkKey(next) ? { before: was, after: now } : {}) })
  return true
}

export function deleteLinks(guids: readonly string[]): void {
  const set = new Set(guids)
  const gone = labiiaData().links.filter((l) => set.has(l.guid))
  if (gone.length === 0 || editRefused()) return
  const name = gone.length === 1 ? linkText(gone[0]) : undefined
  editLabiia(({ links }) => ({ links: links.filter((l) => !set.has(l.guid)) }))
  recordEvent({ scope: 'link', action: 'delete', target: name ? { guid: gone[0].guid, name } : undefined, counts: { links: gone.length } })
}

/** A type of the researcher's own; one with that name already there is used. */
export function createLinkType(name: string, direction: LinkType['direction']): string | null {
  const clean = name.trim()
  if (!clean) return null
  const known = linkTypes().find((x) => linkTypeName(x).toLocaleLowerCase() === clean.toLocaleLowerCase())
  if (known) return known.guid
  if (editRefused()) return null
  const guid = generateGuid()
  editLabiia((d) => ({ linkTypes: [...d.linkTypes, { guid, name: clean, direction }] }))
  recordEvent({ scope: 'link', action: 'type-create', target: { guid, name: clean } })
  return guid
}
