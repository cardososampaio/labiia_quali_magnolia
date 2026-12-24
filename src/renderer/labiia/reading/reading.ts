/**
 * Keeping track of what has been read.
 *
 * "Read" is an ordinary attribute with one value, made the first time a
 * document is marked. A document with no value of it is unread; any value
 * counts as read, so the attribute and its value can be renamed. The mark
 * in `attributeMeta` says which attribute it is, whatever it's called and
 * whatever the interface's language.
 */
import { t } from '../../i18n'
import type { TagCategory, TextSource } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { assignMany, setManyValues, tagValue, valueKey } from '../attributes/subjects'
import { editLabiia } from '../state/edit'
import { labiiaData } from '../state/store'
import { canEditProject } from '../tabular-import/attributes'
import { uniqueNamer } from '../tabular-import/model'

/** How the program names the attribute and its value in each language. */
const NAMES = new Set(['leitura', 'lectura', 'reading'])
const VALUES = new Set(['lido', 'leído', 'read'])

/** A note is the researcher's own writing, not material to read. */
function isReadable(source: TextSource): boolean {
  return source.sourceType !== 'note'
}

/** The attributes that mark reading. Merging two copies of a project that
 *  made it under different names leaves two, and both count. */
function readingAttributes(): TagCategory[] {
  const meta = labiiaData().attributeMeta
  return useTagStore.getState().categories.filter((c) => meta[c.guid]?.role === 'reading')
}

export function readDocuments(): Set<string> {
  const attributes = new Set(readingAttributes().map((c) => c.guid))
  const read = new Set<string>()
  if (attributes.size === 0) return read
  for (const tag of useTagStore.getState().tags) {
    if (tag.categoryGuid && attributes.has(tag.categoryGuid)) {
      for (const guid of tag.memberSourceGuids) read.add(guid)
    }
  }
  return read
}

/** An attribute that is recognisably this one and lost its mark: a program
 *  that doesn't know the mark keeps the attribute and drops it. One of the
 *  same name with other values is the researcher's own, and is left alone. */
function unmarked(): TagCategory | undefined {
  const { categories, tags } = useTagStore.getState()
  return categories.find(
    (c) =>
      NAMES.has(valueKey(c.name)) &&
      (c.type === 'list' || c.type === 'text') &&
      (c.listOptions ?? []).every((o) => VALUES.has(valueKey(o))) &&
      tags.every((tag) => tag.categoryGuid !== c.guid || VALUES.has(valueKey(tagValue(tag))))
  )
}

function ensureReadingAttribute(): TagCategory {
  const existing = readingAttributes()[0]
  if (existing) return existing
  let found = unmarked()
  if (!found) {
    const store = useTagStore.getState()
    const name = uniqueNamer(store.categories.map((c) => c.name))(t('labiia.reading.attribute'))
    const guid = store.createCategory(name, 'list', [t('labiia.reading.value')])
    found = useTagStore.getState().categories.find((c) => c.guid === guid)!
  }
  const { guid } = found
  editLabiia((d) => ({
    attributeMeta: { ...d.attributeMeta, [guid]: { ...d.attributeMeta[guid], cardinality: 'one', role: 'reading' } }
  }))
  return found
}

/** The documents among `guids` that can be marked: notes can't. */
export function readableAmong(guids: Iterable<string>): string[] {
  const readable = new Set(useDocumentStore.getState().sources.filter(isReadable).map((s) => s.guid))
  return [...guids].filter((guid) => readable.has(guid))
}

/** One change, so one Undo. Returns how many documents were marked. */
export function markAsRead(guids: Iterable<string>): number {
  const read = readDocuments()
  const targets = readableAmong(guids).filter((guid) => !read.has(guid))
  if (targets.length === 0 || !canEditProject()) return 0
  const attribute = ensureReadingAttribute()
  // The value already in use, so the language changing doesn't make a second.
  const used = useTagStore.getState().tags.find((tag) => tag.categoryGuid === attribute.guid)
  const value = used ? tagValue(used) : attribute.listOptions?.[0] ?? t('labiia.reading.value')
  assignMany(targets.map((sourceGuid) => ({ ref: { kind: 'document', sourceGuid }, categoryGuid: attribute.guid, value })))
  return targets.length
}

/** One change, so one Undo. Returns how many documents became unread. */
export function markAsUnread(guids: Iterable<string>): number {
  const read = readDocuments()
  const targets = [...guids].filter((guid) => read.has(guid))
  if (targets.length === 0 || !canEditProject()) return 0
  const attributes = readingAttributes()
  setManyValues(
    targets.flatMap((sourceGuid) =>
      attributes.map((c) => ({ ref: { kind: 'document' as const, sourceGuid }, categoryGuid: c.guid, values: [] }))
    )
  )
  return targets.length
}

export function readingProgress(): { read: number; total: number } {
  const read = readDocuments()
  const readable = useDocumentStore.getState().sources.filter(isReadable)
  return { read: readable.filter((s) => read.has(s.guid)).length, total: readable.length }
}

/** An unread document, other than the one on screen when there is another. */
export function pickUnread(random: () => number = Math.random): string | null {
  const read = readDocuments()
  const { sources, viewedDocumentGuid } = useDocumentStore.getState()
  const unread = sources.filter((s) => isReadable(s) && !read.has(s.guid)).map((s) => s.guid)
  const others = unread.filter((guid) => guid !== viewedDocumentGuid)
  const pool = others.length > 0 ? others : unread
  return pool.length > 0 ? pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))] : null
}

/** Opens one, or says why there is none. It only reads, so it works on a
 *  project that can't be changed. */
export function openRandomUnread(): void {
  const guid = pickUnread()
  if (guid) {
    useDocumentStore.getState().viewDocument(guid)
    return
  }
  const any = useDocumentStore.getState().sources.some(isReadable)
  void window.api.showMessage(t(any ? 'labiia.reading.allRead' : 'labiia.reading.noDocuments'), 'info')
}
