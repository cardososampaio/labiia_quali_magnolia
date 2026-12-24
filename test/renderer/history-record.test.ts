import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}), emit: vi.fn(), emitTo: vi.fn() }))

import { asOneImport, installHistoryRecording, recordAiApproval, recordExport } from '../../src/renderer/labiia/history/record'
import { setSnapshotHost } from '../../src/renderer/labiia/snapshots/host'
import { changedSinceSave, projectOpenedAsSaved, savedByThePerson } from '../../src/renderer/labiia/last-saved'
import { recordEvent } from '../../src/renderer/labiia/state/edit'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

const events = () => useLabiiaState.getState().events
const said = () => events().map((e) => `${e.origin} ${e.scope}.${e.action}`)
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const add = (name: string, type?: 'note') => useDocumentStore.getState().addSource(name, 'texto sigiloso', type)

beforeAll(() => installHistoryRecording())

beforeEach(() => {
  setSnapshotHost(null)
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null, newerFormat: null })
  useCodeStore.getState().setCodes([])
  useDocumentStore.setState({ sources: [], sourceContents: {}, folders: [], sourceFolder: {} })
  useTagStore.setState({ categories: [], tags: [] })
  loadLabiiaState(undefined)
  startUndoAfresh()
})

describe('documents and attributes in the history', () => {
  it('tells one import of several documents once, with names and counts only', async () => {
    add('Entrevista 1')
    add('Entrevista 2')
    await tick()
    expect(said()).toEqual(['import import.documents'])
    expect(events()[0].counts).toEqual({ documents: 2 })
    expect(JSON.stringify(events())).not.toContain('sigiloso')
  })

  it('tells nothing for a new note, or for documents put in place by opening or merging', async () => {
    add('Diário', 'note')
    useDocumentStore.getState().setSources([], {})
    await tick()
    expect(events()).toEqual([])
  })

  it('tells a deletion, and Undo as another entry', async () => {
    const guid = add('Entrevista 1')
    await tick()
    startUndoAfresh()
    useDocumentStore.getState().removeSource(guid)
    await tick()
    useUndoStore.getState().undo()
    await tick()
    expect(said()).toEqual(['import import.documents', 'edit document.delete', 'undo document.delete'])
    expect(events()[1].target?.name).toBe('Entrevista 1')
  })

  it('gives one entry to an import that pauses between files', async () => {
    await asOneImport(async () => {
      add('a')
      await tick()
      useTagStore.getState().createCategory('Ano', 'numeric')
      add('b')
    })
    expect(said()).toEqual(['import import.documents'])
    expect(events()[0].counts).toEqual({ documents: 2 })
  })

  it('tells attributes made and deleted, but not each value given', async () => {
    const tags = useTagStore.getState()
    const guid = tags.createCategory('Cargo', 'list', ['a'])
    tags.createTag('Cargo:a', guid, 'a')
    await tick()
    useTagStore.getState().deleteCategory(guid)
    await tick()
    expect(said()).toEqual(['edit attribute.create', 'edit attribute.delete'])
    expect(events()[0].counts).toEqual({ attributes: 1, values: 0 })
  })

  it('does not tell twice an operation that already describes itself', async () => {
    useTagStore.getState().createCategory('Lido', 'list', ['sim'])
    recordEvent({ scope: 'attribute', action: 'create', target: { name: 'Lido' } })
    await tick()
    expect(events()).toHaveLength(1)
  })

  it('counts an AI approval by what it did', () => {
    recordAiApproval([
      { change: { type: 'newCode' } }, { change: { type: 'addCoding' } }, { change: { type: 'addCoding' } }
    ] as never)
    expect(events()[0]).toMatchObject({ origin: 'ai', scope: 'ai', action: 'approve', counts: { codes: 1, passages: 2, changes: 3 } })
  })
})

describe('exports in the history', () => {
  const saves: unknown[] = []
  beforeEach(() => {
    saves.length = 0
    setSnapshotHost({
      save: async (opts) => {
        saves.push(opts)
        useProjectStore.getState().markClean()
        if (opts?.byThePerson) savedByThePerson()
        return { ok: true }
      },
      reopen: async () => 'opened'
    })
    useProjectStore.getState().markClean()
    projectOpenedAsSaved()
  })

  it('records the kind and counts, and leaves nothing to ask about on closing', async () => {
    await recordExport({ action: 'table', format: 'XLSX', counts: { rows: 3 } })
    expect(events()[0]).toMatchObject({ scope: 'export', action: 'table', after: 'XLSX', counts: { rows: 3 } })
    expect(saves).toEqual([{ byThePerson: true, quiet: true }])
    expect(changedSinceSave()).toBe(false)
  })

  it('leaves unsaved work for the person to decide about', async () => {
    useProjectStore.getState().markDirty()
    await recordExport({ action: 'pdf' })
    expect(events()).toHaveLength(1)
    expect(saves).toEqual([])
    expect(changedSinceSave()).toBe(true)
  })

  it('is not undone', async () => {
    startUndoAfresh()
    await recordExport({ action: 'corpus' })
    expect(useLabiiaState.getState().inEffect).toEqual([])
  })

  it('records nothing, without complaint, on a project that can only be read', async () => {
    useProjectStore.setState({ checkoutMarker: { userName: 'outra pessoa' } as never })
    await recordExport({ action: 'table' })
    useProjectStore.setState({ checkoutMarker: null, newerFormat: '9.0' })
    await recordExport({ action: 'table' })
    expect(events()).toEqual([])
    expect(useProjectStore.getState().isDirty).toBe(false)
    expect(useProjectStore.getState().checkoutConflictMarker).toBeNull()
  })
})
