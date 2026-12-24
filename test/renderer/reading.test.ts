import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { i18n } from '../../src/renderer/i18n'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import { labiiaData, useLabiiaState } from '../../src/renderer/labiia/state/store'
import {
  markAsRead,
  markAsUnread,
  openRandomUnread,
  pickUnread,
  readDocuments,
  readingProgress
} from '../../src/renderer/labiia/reading/reading'
import type { TextSource } from '../../src/renderer/models/types'

// Read is one attribute, recognised whatever it's called; unread is having
// no value of it. Notes are the researcher's own writing and don't count.

const source = (guid: string, sourceType?: TextSource['sourceType']): TextSource =>
  ({ guid, name: guid, sourceType, selections: [] }) as unknown as TextSource

const messages: string[] = []
const undo = () => useUndoStore.getState().undo()
const attributes = () => useTagStore.getState().categories
const tags = () => useTagStore.getState().tags

beforeEach(async () => {
  vi.stubGlobal('window', { api: { showMessage: async (m: string) => { messages.push(m) } } })
  messages.length = 0
  await i18n.changeLanguage('pt-BR')
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null, checkoutConflictMarker: null, newerFormat: null, isDirty: false })
  useTagStore.setState({ tags: [], categories: [] })
  useDocumentStore.setState({ sources: [source('A'), source('B'), source('C'), source('N', 'note')], viewedDocumentGuid: null, openTabs: [] })
  startUndoAfresh()
})

afterAll(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

describe('marking what was read', () => {
  it('makes the attribute once, with one value, and marks several documents in one change', () => {
    expect(markAsRead(['A', 'B'])).toBe(2)
    expect(markAsRead(['B', 'C'])).toBe(1)
    expect(attributes().map((c) => [c.name, c.type, c.listOptions])).toEqual([['Leitura', 'list', ['Lido']]])
    expect(tags()).toHaveLength(1)
    expect(tags()[0].memberSourceGuids).toEqual(['A', 'B', 'C'])
    expect(labiiaData().attributeMeta[attributes()[0].guid]).toEqual({ cardinality: 'one', role: 'reading' })
    expect(useProjectStore.getState().isDirty).toBe(true)
  })

  it('is taken back by one Undo, attribute and all', () => {
    markAsRead(['A', 'B', 'C'])
    undo()
    expect(attributes()).toEqual([])
    expect(tags()).toEqual([])
    expect(labiiaData().attributeMeta).toEqual({})
  })

  it('unmarks only the documents asked for, in one step', () => {
    markAsRead(['A', 'B', 'C'])
    useUndoStore.getState().clearHistory()
    startUndoAfresh()
    expect(markAsUnread(['A', 'B', 'N'])).toBe(2)
    expect([...readDocuments()]).toEqual(['C'])
    undo()
    expect([...readDocuments()].sort()).toEqual(['A', 'B', 'C'])
  })

  it('leaves notes and unknown documents out', () => {
    expect(markAsRead(['N', 'gone'])).toBe(0)
    expect(attributes()).toEqual([])
    expect(useProjectStore.getState().isDirty).toBe(false)
  })

  it('keeps using the same attribute and value when the interface changes language or they are renamed', async () => {
    markAsRead(['A'])
    await i18n.changeLanguage('es')
    markAsRead(['B'])
    const [attribute] = attributes()
    useTagStore.getState().renameCategory(attribute.guid, 'Primeira leitura')
    markAsRead(['C'])
    expect(attributes()).toHaveLength(1)
    expect(tags()).toHaveLength(1)
    expect(readingProgress()).toEqual({ read: 3, total: 3 })
  })

  it('recognises its own attribute after the mark was lost, but not one the researcher made', () => {
    markAsRead(['A'])
    useLabiiaState.setState((s) => ({ data: { ...s.data, attributeMeta: {} } }))
    expect(readDocuments().size).toBe(0)
    markAsRead(['B'])
    expect(attributes()).toHaveLength(1)
    expect([...readDocuments()].sort()).toEqual(['A', 'B'])

    useTagStore.setState({
      categories: [{ guid: 'MINE', name: 'Leitura', type: 'list', listOptions: ['fácil', 'difícil'] }],
      tags: [{ guid: 'T', name: 'Leitura:fácil', value: 'fácil', categoryGuid: 'MINE', memberSourceGuids: ['A'], memberCodeGuids: [] }]
    })
    useLabiiaState.setState((s) => ({ data: { ...s.data, attributeMeta: {} } }))
    expect(readDocuments().size).toBe(0)
    markAsRead(['B'])
    expect(attributes().map((c) => c.name)).toEqual(['Leitura', 'Leitura (2)'])
    expect([...readDocuments()]).toEqual(['B'])
  })

  it('changes nothing while someone else has the project, or when a newer version saved it', () => {
    useProjectStore.setState({ checkoutMarker: { userName: 'outra pessoa' } as never })
    expect(markAsRead(['A'])).toBe(0)
    expect(useProjectStore.getState().checkoutConflictMarker).not.toBeNull()
    useProjectStore.setState({ checkoutMarker: null, newerFormat: 'labiia_quali 9' })
    expect(markAsRead(['A'])).toBe(0)
    expect(attributes()).toEqual([])
    expect(useProjectStore.getState().isDirty).toBe(false)
  })
})

describe('opening an unread document at random', () => {
  it('chooses among the unread ones, moving off the one on screen', () => {
    markAsRead(['A'])
    for (const r of [0, 0.5, 0.999]) expect(['B', 'C']).toContain(pickUnread(() => r))
    useDocumentStore.setState({ viewedDocumentGuid: 'B' })
    expect(pickUnread(() => 0)).toBe('C')
    markAsRead(['C'])
    expect(pickUnread(() => 0)).toBe('B')
  })

  it('only opens it: nothing is marked, even on a project that cannot be changed', () => {
    useProjectStore.setState({ newerFormat: 'labiia_quali 9' })
    openRandomUnread()
    expect(['A', 'B', 'C']).toContain(useDocumentStore.getState().viewedDocumentGuid)
    expect(attributes()).toEqual([])
    expect(labiiaData().attributeMeta).toEqual({})
  })

  it('says when there is none left, or none at all', () => {
    markAsRead(['A', 'B', 'C'])
    openRandomUnread()
    useDocumentStore.setState({ sources: [source('N', 'note')] })
    openRandomUnread()
    expect(messages).toEqual(['Todos os documentos já foram lidos.', 'Não há documentos para abrir.'])
    expect(useDocumentStore.getState().viewedDocumentGuid).toBeNull()
  })
})
