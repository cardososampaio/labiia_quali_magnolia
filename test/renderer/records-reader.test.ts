// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import type { PendingSelection } from '../../src/renderer/stores/pending-selection-store'
import { SYSTEM_ROOT_GUID, analyticSelections } from '../../src/renderer/labiia/system-codes'
import { separateSystem } from '../../src/renderer/labiia/system-codes/separate'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { goToEvidence } from '../../src/renderer/labiia/records/go-to-evidence'
import { evidenceIndex, supportedBy } from '../../src/renderer/labiia/records/evidence-index'
import { recordLines, recordMarks, useRecordCard, useShowRecords } from '../../src/renderer/labiia/records/reader-marks'
import { RecordToggle } from '../../src/renderer/labiia/records/reader-marks-view'
import { RecordCard } from '../../src/renderer/labiia/records/reader-card'
import { RecordMenuItems, RecordPicker, useRecordPicker } from '../../src/renderer/labiia/records/reader-menu'
import { useRecordsUi } from '../../src/renderer/labiia/records/records-store'
import { buildDocumentPdfHtml } from '../../src/renderer/utils/coded-pdf/export-coded-pdf'
import { CodedTextView } from '../../src/renderer/components/DocumentViewer/CodedTextView'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useSurveyViewStore } from '../../src/renderer/stores/survey-view-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver
globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof IntersectionObserver

const code = (guid: string, name: string, children: Code[] = []): Code =>
  ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const sel = (guid: string, start: number, end: number, ...codeGuids: string[]): PlainTextSelection =>
  ({ guid, startPosition: start, endPosition: end, codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c })) }) as PlainTextSelection

const TEXT = '😀 A escola fechou.\nO posto abriu. A escola fechou.'
const CODES = [
  code('ESCOLA', 'Escola'),
  code(SYSTEM_ROOT_GUID.records, 'Fichas', [code('TPOL', 'Política'), code('TEV', 'Evento')])
]
const type = (guid: string, name: string, codeGuid: string) =>
  ({ guid, name, codeGuid, fields: [{ guid: `${guid}-f`, name: 'Nome', type: 'text', cardinality: 'one' }] })
const evidence = (selectionGuid: string, start?: number, end?: number, text?: string, extra: object = {}) =>
  ({ sourceGuid: 'DOC', selectionGuid, ...(start === undefined ? {} : { start, end }), ...(text ? { text } : {}), ...extra })
const record = (guid: string, typeGuid: string, list: object[], said?: string) => ({
  guid, typeGuid, about: { kind: 'document', sourceGuid: 'DOC' }, evidence: list, createdAt: '2026-01-01T00:00:00Z', origin: 'manual',
  values: said ? { [`${typeGuid}-f`]: { state: 'filled', values: [said] } } : {}
})

// Code points: the emoji is one of them and two UTF-16 units.
const FIRST = [2, 18] as const // "A escola fechou."
const SHARED = sel('BOTH', FIRST[0], FIRST[1], 'ESCOLA', 'TPOL')
const ONLY = sel('ONLY', 19, 33, 'TPOL') // "O posto abriu."

const source = (selections: PlainTextSelection[] = [SHARED, ONLY]): TextSource =>
  ({ guid: 'DOC', name: 'Entrevista', sourceType: 'text', selections }) as unknown as TextSource
const state = (records: object[] = [record('R1', 'POL', [evidence('BOTH', ...FIRST, 'A escola fechou.'), evidence('ONLY', 19, 33, 'O posto abriu.')], 'Merenda')]) =>
  ({ format: 1, recordTypes: [type('POL', 'Política', 'TPOL'), type('EV', 'Evento', 'TEV')], records, events: [] })

const docs = () => useDocumentStore.getState()
const records = () => useLabiiaState.getState().data.records

beforeEach(() => {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.setState({ codes: CODES })
  useDocumentStore.setState({ sources: [source()], sourceContents: { DOC: TEXT }, scrollTarget: null, viewedDocumentGuid: null } as never)
  useTagStore.setState({ tags: [], categories: [] } as never)
  loadLabiiaState(state())
  useShowRecords.setState({ show: true })
  useRecordCard.getState().close()
  useRecordPicker.setState({ selection: null })
  useRecordsUi.setState(useRecordsUi.getInitialState(), true)
})

describe('opening the document at the evidence', () => {
  const at = () => {
    const t = docs().scrollTarget
    return t && [t.startCp, t.endCp]
  }

  it('goes to the passage by its own place, not the kept one', () => {
    expect(goToEvidence(evidence('ONLY', 0, 3, 'outra coisa') as never)).toBe(true)
    expect(docs().viewedDocumentGuid).toBe('DOC')
    expect(at()).toEqual([19, 33])
  })

  it('without the mark, goes by the words, to the occurrence nearest where they were', () => {
    useDocumentStore.setState({ sources: [source([])] })
    expect(goToEvidence(evidence('GONE', 30, 46, 'A escola fechou.') as never)).toBe(true)
    expect(at()).toEqual([34, 50])
    expect(goToEvidence(evidence('GONE', 2, 18, 'A escola fechou.') as never)).toBe(true)
    expect(at()).toEqual([2, 18])
  })

  it('opens the document and says so when the words are gone', () => {
    useDocumentStore.setState({ sources: [source([])] })
    expect(goToEvidence(evidence('GONE', 2, 18, 'A praça reabriu.') as never)).toBe(false)
    expect(docs().viewedDocumentGuid).toBe('DOC')
    expect(docs().scrollTarget).toBeNull()
  })

  it('cannot open a document that is gone, nor find a lost area', () => {
    expect(goToEvidence({ sourceGuid: 'NADA', selectionGuid: 'x' })).toBe(false)
    expect(docs().viewedDocumentGuid).toBeNull()
    expect(goToEvidence(evidence('GONE') as never)).toBe(false)
    expect(docs().viewedDocumentGuid).toBe('DOC')
  })

  it('goes to the answer of a survey', () => {
    const cell = { respondentId: 'r2', questionId: 'q1' }
    useDocumentStore.setState({ sources: [source([{ ...sel('CELL', 0, 4, 'TPOL'), surveyCell: cell }])] })
    expect(goToEvidence(evidence('CELL', 0, 4, 'abcd', { surveyCell: cell }) as never)).toBe(true)
    expect(docs().viewedDocumentGuid).toBe('DOC')
    expect(useSurveyViewStore.getState().scrollTarget).toMatchObject({ surveyGuid: 'DOC', ...cell })
  })
})

describe('moving a code that shares its passage with evidence', () => {
  it('leaves the evidence where it was, still of its record, in one Undo', () => {
    startUndoAfresh()
    docs().updateSelectionLineAnchors('DOC', 'BOTH', 1, 1)
    const list = docs().sources[0].selections
    const moved = list.find((s) => s.guid === 'BOTH')!
    const kept = list.find((s) => s.guid !== 'BOTH' && s.codings.some((c) => c.codeGuid === 'TPOL') && s.startPosition === FIRST[0])!
    expect([moved.startPosition, moved.codings.map((c) => c.codeGuid)]).toEqual([19, ['ESCOLA']])
    expect(kept.endPosition).toBe(FIRST[1])
    expect(records()[0].evidence.map((e) => e.selectionGuid)).toEqual([kept.guid, 'ONLY'])
    useUndoStore.getState().undo()
    expect(records()[0].evidence.map((e) => e.selectionGuid)).toEqual(['BOTH', 'ONLY'])
    expect(docs().sources[0].selections.map((s) => s.guid)).toEqual(['BOTH', 'ONLY'])
  })

  it('splits nothing that is only the record\'s or only the researcher\'s', () => {
    const list = [ONLY, sel('MINE', 0, 4, 'ESCOLA')]
    expect(separateSystem(list, 'ONLY', CODES)).toBe(list)
    expect(separateSystem(list, 'MINE', CODES)).toBe(list)
  })

  it('evidence is no code of the coded document that is exported', async () => {
    const html = await buildDocumentPdfHtml(docs().sources[0], TEXT, true)
    expect(html).toContain('Escola')
    expect(html).not.toMatch(/Política|Fichas/)
  })

  it('evidence is no code of the reader', () => {
    expect(analyticSelections(docs().sources[0].selections, CODES).map((s) => [s.guid, s.codings.map((c) => c.codeGuid)]))
      .toEqual([['BOTH', ['ESCOLA']]])
  })
})

describe('which records a passage supports', () => {
  it('knows it by its guid or by its place, each record once', () => {
    const index = evidenceIndex(records())
    expect(supportedBy(index, 'DOC', SHARED).map((s) => s.record.guid)).toEqual(['R1'])
    expect(supportedBy(index, 'DOC', sel('NEW-GUID', 19, 33)).map((s) => s.record.guid)).toEqual(['R1'])
    expect(supportedBy(index, 'OTHER', SHARED)).toEqual([])
    const area = { ...sel('AREA', 19, 33), pdfRegion: { page: 1, x: 0, y: 0, width: 1, height: 1 } }
    expect(supportedBy(index, 'DOC', area)).toEqual([])
    expect(evidenceIndex(records())).toBe(index)
  })

  it('marks only the passages some record uses', () => {
    const list = [SHARED, ONLY, sel('LOOSE', 34, 40, 'TEV')]
    expect(recordMarks(list, CODES, records(), 'DOC').map((m) => [m.selectionGuid, m.names])).toEqual([['BOTH', 'Política'], ['ONLY', 'Política']])
  })

  it('places each on its lines', () => {
    const marks = recordMarks([sel('BOTH', 2, 25, 'TPOL'), ONLY], CODES, records(), 'DOC')
    const lines = recordLines(marks, [0, 10, 20, 30, 40])
    expect([...lines.starts.keys()]).toEqual([0, 1])
    expect(lines.along.map((m) => m?.selectionGuid)).toEqual(['BOTH', 'BOTH', 'BOTH', 'ONLY', undefined])
  })

  it('stays quick with two thousand pieces of evidence', () => {
    const list = Array.from({ length: 2000 }, (_, i) => sel(`s${i}`, i * 10, i * 10 + 8, 'TPOL'))
    const many = Array.from({ length: 2000 }, (_, i) => record(`r${i}`, 'POL', [evidence(`s${i}`, i * 10, i * 10 + 8)]))
    loadLabiiaState(state(many))
    const starts = Array.from({ length: 2000 }, (_, i) => i * 10)
    const before = performance.now()
    const marks = recordMarks(list, CODES, records(), 'DOC')
    recordLines(marks, starts)
    const took = performance.now() - before
    console.log(`2000 pieces of evidence marked in ${took.toFixed(1)} ms`)
    expect(marks).toHaveLength(2000)
    expect(took).toBeLessThan(500)
  })
})

// ── On screen ─────────────────────────────────────────────────────────

function mount(node: () => ReturnType<typeof createElement>) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node()))
  return { host, close: () => { act(() => root.unmount()); host.remove() } }
}
const click = (el: Element | null | undefined) => act(() => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)

describe('the icon beside the text and its card', () => {
  const text = () => createElement(CodedTextView, {
    text: TEXT, recordSource: 'DOC', selections: docs().sources[0].selections, codes: CODES,
    onTextSelected: () => {}, onCodingRightClick: () => {}
  })

  it('shows the icon, opens what the passage supports, and takes it out', () => {
    const v = mount(text)
    const card = mount(() => createElement(RecordCard))
    const icon = v.host.querySelector('[data-record-chip="BOTH"]')!
    expect(icon.getAttribute('aria-label')).toBe('Política')
    click(icon)
    const open = document.querySelector('.labiia-record-card')!
    expect(open.textContent).toContain('Merenda')
    expect(open.textContent).toContain('Entrevista')
    click(button('Take out of the record'))
    expect(records()[0].evidence.map((e) => e.selectionGuid)).toEqual(['ONLY'])
    // The researcher's code stays; the record's mark goes; the card closes.
    expect(docs().sources[0].selections[0].codings.map((c) => c.codeGuid)).toEqual(['ESCOLA'])
    expect(document.querySelector('.labiia-record-card')).toBeNull()
    card.close()
    v.close()
  })

  it('draws nothing once turned off, and offers the switch only where there is evidence', () => {
    const toggle = mount(() => createElement(RecordToggle, { sourceGuid: 'DOC' }))
    const v = mount(text)
    expect(v.host.querySelectorAll('[data-record-chip]').length).toBeGreaterThan(0)
    click(toggle.host.querySelector('button'))
    expect(v.host.querySelectorAll('[data-record-chip]')).toHaveLength(0)
    act(() => useDocumentStore.setState({ sources: [source([sel('MINE', 0, 4, 'ESCOLA')])] }))
    expect(toggle.host.querySelector('button')).toBeNull()
    v.close()
    toggle.close()
  })
})

describe('the menu of a selected passage', () => {
  const picked: PendingSelection = { kind: 'text', sourceGuid: 'DOC', startCp: 34, endCp: 50, selectedText: 'A escola fechou.' }
  const menu = () => {
    let done = 0
    const v = mount(() => createElement(RecordMenuItems, { selection: picked, onDone: () => { done++ } }))
    const items = () => [...v.host.querySelectorAll('.context-menu-item')]
    return { ...v, items, texts: () => items().map((x) => x.textContent), done: () => done }
  }

  it('is a single item in a project that uses no records', () => {
    loadLabiiaState(undefined)
    const v = menu()
    expect(v.texts()).toEqual(['New record…'])
    v.close()
  })

  it('names the type when there is one', () => {
    loadLabiiaState({ ...state([]), recordTypes: [type('POL', 'Política', 'TPOL')] })
    const v = menu()
    expect(v.texts()).toEqual(['New record: Política'])
    v.close()
  })

  it('lists the types when there are several', () => {
    const v = menu()
    expect(v.texts()).toEqual(['New record of…', 'Add passage to a record…'])
    const more = v.items()[0]
    expect(more.getAttribute('aria-expanded')).toBe('false')
    act(() => { more.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(v.texts()).toEqual(['New record of…', 'Política', 'Evento', 'Add passage to a record…'])
    click(v.items()[2])
    expect(v.done()).toBe(1)
    v.close()
  })

  it('adds the passage to the chosen record, and says when it has it already', () => {
    const v = menu()
    const picker = mount(() => createElement(RecordPicker))
    click(v.items()[1])
    const row = () => document.querySelector('[data-record-row]')
    expect(row()!.textContent).toContain('Merenda')
    click(row())
    expect(records()[0].evidence).toHaveLength(3)
    expect(useRecordPicker.getState().selection).toBeNull()
    click(v.items()[1])
    click(row())
    expect(records()[0].evidence).toHaveLength(3)
    expect(document.querySelector('.labiia-record-picker [role="status"]')!.textContent).toBe('That record already has this passage.')
    picker.close()
    v.close()
  })

  it('changes nothing in a project that cannot be edited', () => {
    useProjectStore.setState({ newerFormat: 9 } as never)
    const v = menu()
    click(v.items()[1])
    expect(useRecordPicker.getState().selection).toBeNull()
    v.close()
  })
})
