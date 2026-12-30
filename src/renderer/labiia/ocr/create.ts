/**
 * The recognised text as a new text document beside the original, which is
 * left as it was: changing a PDF's text would move everything coded on it.
 */
import type { TFunction } from 'i18next'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { editRefused, recordEvent } from '../state/edit'
import { uniqueNamer } from '../tabular-import/model'
import type { PageTurn } from './protocol'

export interface RecognizedPage {
  page: number
  /** The text as the person left it. */
  text: string
  /** Whether the person compared it with the image. */
  checked: boolean
  /** Only an area of the page was read. */
  area?: boolean
  /** How the page was turned to be read, when it came crooked or on its side. */
  turn?: PageTurn
}

/** Each page's text under its number, saying which pages weren't checked. */
export function documentText(pages: RecognizedPage[], t: TFunction): string {
  return pages.map((p) => {
    const marker = t(p.area ? 'labiia.ocr.marker.area' : 'labiia.ocr.marker.page', { page: p.page })
    const state = p.checked ? '' : ` — ${t('labiia.ocr.marker.unchecked')}`
    return `[${marker}${state}]\n\n${p.text.trim()}`.trimEnd()
  }).join('\n\n') + '\n'
}

/**
 * Adds the document, in the original's folder, with its characteristics if
 * asked: one Undo takes all of it back. Null when the project can't be changed.
 */
export function createRecognizedDocument(
  sourceGuid: string,
  pages: RecognizedPage[],
  copyCharacteristics: boolean,
  t: TFunction
): string | null {
  if (editRefused()) return null
  const documents = useDocumentStore.getState()
  const original = documents.sources.find((s) => s.guid === sourceGuid)
  if (!original || pages.length === 0) return null
  const name = uniqueNamer(documents.sources.map((s) => s.name))(t('labiia.ocr.documentName', { name: original.name }))
  const guid = documents.addSource(name, documentText(pages, t))
  const folder = documents.sourceFolder[sourceGuid]
  if (folder) useDocumentStore.getState().moveSourceToFolder(guid, folder)
  if (copyCharacteristics) {
    for (const tag of useTagStore.getState().tags) {
      if (tag.memberSourceGuids.includes(sourceGuid)) useTagStore.getState().assignTagToDocument(tag.guid, guid)
    }
  }
  recordEvent({
    scope: 'import',
    origin: 'import',
    action: 'ocr',
    target: { guid, name },
    before: original.name,
    after: name,
    counts: { pages: pages.length }
  })
  return guid
}
