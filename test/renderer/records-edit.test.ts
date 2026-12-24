// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))

import type { Code, QueryResult, TextSource } from '../../src/renderer/models/types'
import {
  addEvidence, conflictsOf, createRecord, createRecordType, deleteRecords, deleteRecordType,
  mergeRecords, recordsWithEvidence, removeEvidence, setFieldValues
} from '../../src/renderer/labiia/records/edit'
import { placeOf } from '../../src/renderer/labiia/records/evidence'
import { EMPTY_DATA, type ExtractionRecord, type FieldDef } from '../../src/renderer/labiia/state/model'
import { loadLabiiaState, savedLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { rowsFromQueryResults } from '../../src/renderer/labiia/tables/segment-rows'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

// Records and the passages that support them: a passage may support several
// records and be coded by the researcher too, and taking one away never takes
// the others' mark. Everything comes back with Undo and with the saved file.

const FIELDS: FieldDef[] = [
  { guid: 'WHAT', name: 'O quê', type: 'text', cardinality: 'one' },
  { guid: 'WHO', name: 'Quem', type: 'text', cardinality: 'many' }
]
const TEXT = 'A escola fica longe. O ônibus demora.'
const OTHER = 'Pedimos uma creche nova.'
const theme = { guid: 'TEMA', name: 'Tema', isCodable: true, color: '#111111', children: [] } as Code

let typeGuid = ''

beforeEach(() => {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null })
  useCodeStore.getState().setCodes([theme])
  useDocumentStore.setState({
    sources: ['ONE', 'TWO'].map((guid) => ({ guid, name: guid, sourceType: 'text', selections: [] }) as unknown as TextSource),
    sourceContents: { ONE: TEXT, TWO: OTHER }, folders: [], sourceFolder: {}
  })
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
  typeGuid = createRecordType({ name: 'Demanda', fields: FIELDS })!
})

const onSchool = { sourceGuid: 'ONE', selectionGuid: '', start: 0, end: 20 }
const onCreche = { sourceGuid: 'TWO', selectionGuid: '', start: 8, end: 23 }
const data = () => useLabiiaState.getState().data
const records = (): ExtractionRecord[] => data().records
const named = (guid: string) => records().find((r) => r.guid === guid)!
const source = (guid: string) => useDocumentStore.getState().sources.find((s) => s.guid === guid)!
const typeCode = (guid = typeGuid) => data().recordTypes.find((t) => t.guid === guid)!.codeGuid
/** What each passage of a document is coded with. */
const marks = (guid: string) => source(guid).selections.map((s) => s.codings.map((c) => c.codeGuid))
const filled = (...values: string[]) => ({ state: 'filled' as const, values })

describe('evidence', () => {
  it('rests on two documents, is found where it is and supports the record', () => {
    const guid = createRecord({ typeGuid, passages: [onSchool, onCreche] })!
    const record = named(guid)
    expect(record.about).toEqual({ kind: 'document', sourceGuid: 'ONE' })
    expect(record.evidence.map((e) => [e.sourceGuid, e.text])).toEqual([['ONE', 'A escola fica longe.'], ['TWO', 'uma creche nova']])
    expect([marks('ONE'), marks('TWO')]).toEqual([[[typeCode()]], [[typeCode()]]])
    expect(recordsWithEvidence('TWO', record.evidence[1].selectionGuid).map((r) => r.guid)).toEqual([guid])
  })

  it('of one record stays when another of the same type on that passage is deleted', () => {
    const first = createRecord({ typeGuid, passages: [onSchool] })!
    const second = createRecord({ typeGuid, passages: [onSchool] })!
    expect(marks('ONE')).toEqual([[typeCode()]])
    deleteRecords([first])
    expect(marks('ONE')).toEqual([[typeCode()]])
    deleteRecords([second])
    expect(marks('ONE')).toEqual([])
  })

  it('leaves the passage to the research code and to records of other types', () => {
    const actors = createRecordType({ name: 'Atores', fields: [] })!
    const demand = createRecord({ typeGuid, passages: [onSchool] })!
    createRecord({ typeGuid: actors, passages: [onSchool] })
    const passage = source('ONE').selections[0]
    useDocumentStore.getState().addCodingToSelection('ONE', passage.guid, 'TEMA')
    deleteRecords([demand])
    expect(marks('ONE')).toEqual([[typeCode(actors), 'TEMA']])
    deleteRecordType(actors)
    expect(marks('ONE')).toEqual([['TEMA']])
  })

  it('can be added and taken out one passage at a time', () => {
    const guid = createRecord({ typeGuid, passages: [onSchool] })!
    addEvidence(guid, { passages: [onCreche] })
    expect(named(guid).evidence).toHaveLength(2)
    removeEvidence(guid, named(guid).evidence[0].selectionGuid)
    expect(named(guid).evidence.map((e) => e.sourceGuid)).toEqual(['TWO'])
    expect(marks('ONE')).toEqual([])
  })

  it('follows its words when the text of a note is edited, and keeps them if the mark goes', () => {
    const guid = createRecord({ typeGuid, passages: [{ sourceGuid: 'ONE', selectionGuid: '', start: 21, end: 36 }] })!
    useDocumentStore.getState().applyTranscriptEdit('ONE', `Antes disso. ${TEXT}`)
    const [evidence] = named(guid).evidence
    expect(placeOf(evidence)).toMatchObject({ text: 'O ônibus demora', selection: { startPosition: 34, endPosition: 49 } })
    useDocumentStore.getState().removeSelection('ONE', evidence.selectionGuid)
    expect(placeOf(evidence)).toMatchObject({ text: 'O ônibus demora', selection: undefined })
    // Another passage now sits where the evidence used to be: it isn't it.
    useDocumentStore.getState().addSelection('ONE', 21, 36, 'outro')
    expect(placeOf(evidence)).toMatchObject({ text: 'O ônibus demora', selection: undefined })
  })

  it('is never listed as a code of the research', () => {
    createRecord({ typeGuid, passages: [onSchool] })
    const passage = source('ONE').selections[0]
    useDocumentStore.getState().addCodingToSelection('ONE', passage.guid, 'TEMA')
    const [row] = rowsFromQueryResults([{
      sourceGuid: 'ONE', sourceName: 'ONE', selectionGuid: passage.guid, startPosition: 0, endPosition: 20, matchedText: 'A escola fica longe.',
      contextBefore: '', contextAfter: '', matchedCodes: [{ guid: typeCode(), name: 'Demanda' }, { guid: 'TEMA', name: 'Tema' }]
    } as QueryResult], {
      sources: useDocumentStore.getState().sources, sourceContents: { ONE: TEXT }, codes: useCodeStore.getState().codes,
      tags: [], categories: [], folders: [], sourceFolder: {}, cases: {}, memos: [], users: []
    })
    expect(row.codes.map((c) => c.name)).toEqual(['Tema'])
    expect(row.cases).toEqual([])
  })
})

describe('filling in and merging', () => {
  it('empties a field given only blanks, in one change for all cells', () => {
    const a = createRecord({ typeGuid })!
    const b = createRecord({ typeGuid })!
    const before = useLabiiaState.getState().events.length
    expect(setFieldValues([a, b].map((recordGuid) => ({ recordGuid, fieldGuid: 'WHAT', value: filled('x') })))).toBe(2)
    expect(useLabiiaState.getState().events).toHaveLength(before + 1)
    expect(setFieldValues([{ recordGuid: a, fieldGuid: 'WHAT', value: filled('  ') }])).toBe(1)
    expect(named(a).values).toEqual({})
  })

  it('tells the fields in conflict, and keeps what was chosen and all evidence', () => {
    const a = createRecord({ typeGuid, passages: [onSchool], values: { WHAT: filled('ônibus'), WHO: filled('Ana') }, note: 'um' })!
    const b = createRecord({ typeGuid, passages: [onCreche], values: { WHAT: { state: 'missing' }, WHO: filled('Bia') }, note: 'dois' })!
    expect(conflictsOf([named(a), named(b)], FIELDS).map((c) => c.field.guid)).toEqual(['WHAT'])
    expect(mergeRecords([a, b], a, { WHAT: { state: 'missing' } })).toBe(true)
    expect(records()).toHaveLength(1)
    expect(named(a)).toMatchObject({ values: { WHAT: { state: 'missing' }, WHO: filled('Ana', 'Bia') }, note: 'um\n\ndois' })
    expect(named(a).evidence.map((e) => e.sourceGuid)).toEqual(['ONE', 'TWO'])
  })

  it('does nothing to a project open for reading', () => {
    useProjectStore.setState({ newerFormat: 'x' } as never)
    expect(createRecord({ typeGuid, passages: [onSchool] })).toBeNull()
    expect(marks('ONE')).toEqual([])
    useProjectStore.setState({ newerFormat: undefined } as never)
  })
})

describe('saving, reopening and undoing', () => {
  it('a record comes back from the saved state as it was', () => {
    const guid = createRecord({
      typeGuid, passages: [onSchool, onCreche], values: { WHAT: { state: 'notApplicable' }, WHO: filled('Ana') }, note: 'obs'
    })!
    const before = data()
    const saved = JSON.parse(JSON.stringify(savedLabiiaState()))
    loadLabiiaState(undefined)
    expect(records()).toEqual([])
    loadLabiiaState(saved)
    expect(named(guid)).toEqual(before.records[0])
    expect(data().recordTypes).toEqual(before.recordTypes)
  })

  it('one Undo takes back a new record and its marks, and one Redo brings them', () => {
    startUndoAfresh()
    const guid = createRecord({ typeGuid, passages: [onSchool, onCreche] })!
    useUndoStore.getState().undo()
    expect([records(), marks('ONE'), marks('TWO')]).toEqual([[], [], []])
    useUndoStore.getState().redo()
    expect(named(guid).evidence).toHaveLength(2)
    expect(marks('TWO')).toEqual([[typeCode()]])
  })

  it('one Undo brings back deleted records with the marks of their evidence', () => {
    const a = createRecord({ typeGuid, passages: [onSchool] })!
    const b = createRecord({ typeGuid, passages: [onCreche] })!
    startUndoAfresh()
    deleteRecords([a, b])
    expect(marks('ONE')).toEqual([])
    useUndoStore.getState().undo()
    expect(records().map((r) => r.guid)).toEqual([a, b])
    expect([marks('ONE'), marks('TWO')]).toEqual([[[typeCode()]], [[typeCode()]]])
  })
})

/** The time is printed: what matters is that it doesn't grow with the square. */
describe('many records at once', () => {
  it('takes their marks off in one go', () => {
    const count = 5000
    const sources = Array.from({ length: 100 }, (_, d) => ({
      guid: `D${d}`, name: `D${d}`, sourceType: 'text',
      selections: Array.from({ length: count / 100 }, (_, i) => ({ guid: `S${d}-${i}`, startPosition: i, endPosition: i + 8, codings: [{ guid: `C${d}-${i}`, codeGuid: typeCode() }] }))
    }) as unknown as TextSource)
    useDocumentStore.setState({ sources, sourceContents: Object.fromEntries(sources.map((s) => [s.guid, TEXT.repeat(1000)])) })
    const all: ExtractionRecord[] = sources.flatMap((s) => s.selections.map((sel) => ({
      guid: sel.guid, typeGuid, values: {}, createdAt: '', origin: 'manual' as const,
      evidence: [{ sourceGuid: s.guid, selectionGuid: sel.guid, start: sel.startPosition, end: sel.endPosition, text: 'x' }]
    })))
    useLabiiaState.setState((s) => ({ data: { ...s.data, records: all } }))
    const start = performance.now()
    deleteRecords(all.filter((_, i) => i % 2 === 0).map((r) => r.guid))
    console.log(`delete ${count / 2} of ${count} records: ${Math.round(performance.now() - start)} ms`)
    expect(useDocumentStore.getState().sources.flatMap((s) => s.selections)).toHaveLength(count / 2)
    expect(performance.now() - start).toBeLessThan(5000)
  })
})
