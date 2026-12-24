/**
 * The operations of the project's history that happen in Magnolia's own
 * screens: documents imported and deleted, attributes and characteristics
 * created and deleted, AI proposals approved, and everything exported.
 *
 * Documents and attributes are noticed at the actions of their stores, so
 * every screen that uses them is covered. Opening a project, Undo and merging
 * copies put data in place without those actions and record nothing here.
 */
import { listen } from '@tauri-apps/api/event'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { useProjectStore } from '../../stores/project-store'
import { useUndoStore } from '../../stores/undo-store'
import type { AiProposal } from '../../stores/ai-store'
import { projectHasContent } from '../../app/project-file'
import { queueSave } from '../../app/save-queue'
import { recordEvent } from '../state/edit'
import { useLabiiaState } from '../state/store'
import { changedSinceSave } from '../last-saved'
import { changesRefused } from '../snapshots/common'
import { snapshotHost } from '../snapshots/host'

type Named = Map<string, string>

interface Batch {
  /** How much history there was when the operation began. */
  from: number
  documentsAdded: Named
  documentsRemoved: Named
  attributesAdded: Named
  attributesRemoved: Named
  valuesAdded: Named
  valuesRemoved: Named
}

type Kind = Exclude<keyof Batch, 'from'>

let batch: Batch | null = null
let held = 0

function note(kind: Kind, guid: string, name: string): void {
  if (useUndoStore.getState()._restoring) return
  if (!batch) {
    batch = {
      from: useLabiiaState.getState().events.length,
      documentsAdded: new Map(), documentsRemoved: new Map(), attributesAdded: new Map(),
      attributesRemoved: new Map(), valuesAdded: new Map(), valuesRemoved: new Map()
    }
    // What one operation does it does in one go; Undo takes the entry along.
    if (!held) queueMicrotask(flush)
  }
  batch[kind].set(guid, name)
}

const only = (named: Named) => {
  if (named.size !== 1) return undefined
  const [[guid, name]] = named
  return { guid, name }
}

function flush(): void {
  if (held || !batch) return
  const b = batch
  batch = null
  if (changesRefused()) return
  // An operation that already describes itself (a spreadsheet, a merge, an
  // attribute made in the grid) is not told twice.
  const told = useLabiiaState.getState().events.slice(b.from)
  if (told.some((e) => e.origin === 'merge')) return
  const toldOf = (scope: string) => told.some((e) => e.scope === scope || e.scope === 'import')

  if (b.documentsAdded.size && !toldOf('import')) {
    recordEvent({ scope: 'import', action: 'documents', origin: 'import', target: only(b.documentsAdded), counts: { documents: b.documentsAdded.size } })
  }
  if (b.documentsRemoved.size) {
    recordEvent({ scope: 'document', action: 'delete', target: only(b.documentsRemoved), counts: { documents: b.documentsRemoved.size } })
  }
  // Attributes that come with imported documents are part of the import.
  const added = new Map([...b.attributesAdded, ...b.valuesAdded])
  if (added.size && !b.documentsAdded.size && !toldOf('attribute')) {
    recordEvent({
      scope: 'attribute', action: 'create', target: only(added),
      counts: { attributes: b.attributesAdded.size, values: b.valuesAdded.size }
    })
  }
  const removed = new Map([...b.attributesRemoved, ...b.valuesRemoved])
  if (removed.size) {
    recordEvent({
      scope: 'attribute', action: 'delete', target: only(removed),
      counts: { attributes: b.attributesRemoved.size, values: b.valuesRemoved.size }
    })
  }
}

/** For an import that pauses between its files: one entry at the end. */
export async function asOneImport<T>(work: () => Promise<T>): Promise<T> {
  held++
  try {
    return await work()
  } finally {
    held--
    flush()
  }
}

let installed = false

function watchStores(): void {
  const documents = useDocumentStore.getState()
  useDocumentStore.setState({
    addSource: (name, content, sourceType, formatData) => {
      const guid = documents.addSource(name, content, sourceType, formatData)
      // A new note is something written, not imported.
      if (sourceType !== 'note') note('documentsAdded', guid, name)
      return guid
    },
    removeSource: (guid) => {
      const source = useDocumentStore.getState().sources.find((s) => s.guid === guid)
      documents.removeSource(guid)
      if (source) note('documentsRemoved', guid, source.name)
    }
  })
  const tags = useTagStore.getState()
  useTagStore.setState({
    createCategory: (name, type, listOptions) => {
      const guid = tags.createCategory(name, type, listOptions)
      note('attributesAdded', guid, name)
      return guid
    },
    deleteCategory: (guid) => {
      const category = useTagStore.getState().categories.find((c) => c.guid === guid)
      tags.deleteCategory(guid)
      if (category) note('attributesRemoved', guid, category.name)
    },
    createTag: (name, categoryGuid, value) => {
      const guid = tags.createTag(name, categoryGuid, value)
      // A value of an attribute comes into being by being given to something.
      if (!categoryGuid) note('valuesAdded', guid, name)
      return guid
    },
    deleteTag: (guid) => {
      const tag = useTagStore.getState().tags.find((x) => x.guid === guid)
      tags.deleteTag(guid)
      if (tag) note('valuesRemoved', guid, tag.name)
    }
  })
}

/** Proposals of an AI app that were just approved and made. */
export function recordAiApproval(applied: readonly AiProposal[]): void {
  if (applied.length === 0) return
  const count = (type: AiProposal['change']['type']) => applied.filter((p) => p.change.type === type).length
  recordEvent({
    scope: 'ai', action: 'approve', origin: 'ai',
    counts: {
      codes: count('newCode'), passages: count('addCoding'), removed: count('removeCoding'),
      values: count('setAttribute'), records: count('fillRecord'),
      changes: applied.length
    }
  })
}

/** What a window says after saving a file out of the program
 *  (platform/tauri-api.ts): the kind of file and how much, never where. */
export interface Exported {
  action: string
  format?: string
  counts?: Record<string, number>
}

/**
 * Records an export. It changes nothing of the research, so it must not make
 * the program ask about saving when it closes: with nothing else unsaved, the
 * entry is saved as the researcher's own save would. A project that can only
 * be read is exported from without a record.
 */
export async function recordExport({ action, format, counts }: Exported): Promise<void> {
  const project = useProjectStore.getState()
  if (changesRefused() || (!project.filePath && !projectHasContent())) return
  // After any save on its way, which may be what the person just asked for.
  await queueSave(async () => {})
  const untouched = !changedSinceSave() && !!useProjectStore.getState().filePath
  recordEvent({ scope: 'export', action, ...(format ? { after: format } : {}), ...(counts ? { counts } : {}) }, { undoable: false })
  if (untouched) await snapshotHost()?.save({ byThePerson: true, quiet: true })
}

/** Called once, when the main window starts. */
export function installHistoryRecording(): void {
  if (installed) return
  installed = true
  watchStores()
  void listen<Exported>('labiia-exported', (e) => void recordExport(e.payload)).catch((err: unknown) => console.error('[history]', err))
}
