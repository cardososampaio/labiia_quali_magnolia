// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))

import { i18n, t } from '../../src/renderer/i18n'
import type { TextSource } from '../../src/renderer/models/types'
import { assignMany } from '../../src/renderer/labiia/attributes/subjects'
import { RecordsTableDialog } from '../../src/renderer/labiia/records/RecordsTableDialog'
import { createRecord, createRecordType } from '../../src/renderer/labiia/records/edit'
import { stateName } from '../../src/renderer/labiia/records/field-values'
import { exportRecordColumns, recordColumns, recordRows, usedAttributes } from '../../src/renderer/labiia/records/records-table-model'
import { useRecordsUi, closeRecordWindows } from '../../src/renderer/labiia/records/records-store'
import { EMPTY_DATA, type ExtractionRecord, type FieldDef, type RecordType } from '../../src/renderer/labiia/state/model'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { tableData } from '../../src/renderer/labiia/tables/export'
import { applyGridState, resolveColumnIds } from '../../src/renderer/labiia/tables/grid-model'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'

// The table of records: what each column says, what reaches a file (the two
// answers that are not values included), and cells typed, pasted and filled.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FIELDS: FieldDef[] = [
  { guid: 'F-NAME', name: 'Proposta', type: 'text', cardinality: 'one' },
  { guid: 'F-DATE', name: 'Data', type: 'date', cardinality: 'one' },
  { guid: 'F-COST', name: 'Custo', type: 'numeric', cardinality: 'one' },
  { guid: 'F-KIND', name: 'Tipo', type: 'list', listOptions: ['Lei', 'Programa'], cardinality: 'one' }
]
const TEXT = 'A Ana propôs uma lei em 2024. Depois pediu um programa.'

let typeGuid = ''
let first = ''
let second = ''

function project(): void {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null })
  useCodeStore.getState().setCodes([])
  useDocumentStore.setState({
    sources: ['Ana', 'Bia'].map((name, i) => ({ guid: `D${i}`, name, sourceType: 'text', selections: [] }) as unknown as TextSource),
    sourceContents: { D0: TEXT, D1: TEXT }, folders: [], sourceFolder: {}
  })
  useTagStore.setState({ tags: [], categories: [{ guid: 'AGE', name: 'Idade', type: 'numeric' }] })
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
}

const passage = (sourceGuid: string, start: number, end: number) => ({ sourceGuid, selectionGuid: '', start, end })
const records = (): ExtractionRecord[] => useLabiiaState.getState().data.records
const type = (): RecordType => useLabiiaState.getState().data.recordTypes[0]
const context = () => ({
  sources: useDocumentStore.getState().sources, sourceContents: useDocumentStore.getState().sourceContents,
  cases: useCodeStore.getState().codes, tags: useTagStore.getState().tags, categories: useTagStore.getState().categories
})

function setUp(): void {
  project()
  assignMany([{ ref: { kind: 'document', sourceGuid: 'D0' }, categoryGuid: 'AGE', value: '30' }])
  typeGuid = createRecordType({ name: 'Proposta', fields: FIELDS })!
  first = createRecord({
    typeGuid, passages: [passage('D0', 2, 28), passage('D1', 30, 54)],
    values: { 'F-NAME': { state: 'filled', values: ['Lei nova'] }, 'F-DATE': { state: 'filled', values: ['2024-03-05'] }, 'F-COST': { state: 'filled', values: ['3.5'] }, 'F-KIND': { state: 'missing' } }
  })!
  second = createRecord({ typeGuid, passages: [passage('D1', 0, 8)], values: { 'F-COST': { state: 'notApplicable' } } })!
}

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  ;(window as unknown as { api: unknown }).api = { showMessage: vi.fn() }
  setUp()
})

const columnsOf = () => {
  const rows = recordRows(type(), records(), context())
  const columns = recordColumns(type(), { language: 'pt-BR', readOnly: false, attributes: usedAttributes(rows, context().categories) })
  return { rows, columns }
}

describe('the columns', () => {
  it('has a row for each record and says whom it is about and where it comes from', () => {
    const { rows, columns } = columnsOf()
    expect(columns.map((c) => c.id)).toEqual([
      'about', 'document', 'field:F-NAME', 'field:F-DATE', 'field:F-COST', 'field:F-KIND', 'evidenceCount', 'evidence', 'note', 'author', 'createdAt', 'attr:AGE'
    ])
    expect(resolveColumnIds(columns)).not.toContain('evidence')
    expect(resolveColumnIds(columns)).not.toContain('attr:AGE')
    expect([rows[0].about, rows[0].document]).toEqual(['Ana', 'Ana; Bia'])
    const value = (row: number, id: string) => columns.find((c) => c.id === id)!.get(rows[row])
    expect(value(0, 'evidence')).toBe(`Ana: ${TEXT.slice(2, 28)}\nBia: ${TEXT.slice(30, 54)}`)
    expect(value(0, 'evidenceCount')).toBe(2)
    expect(value(0, 'attr:AGE')).toBe(30)
    expect(value(1, 'attr:AGE')).toBeNull()
  })

  it('writes the screen as the language does, and files as stored, with the two answers named', () => {
    const { rows, columns } = columnsOf()
    const screen = (row: number, id: string) => columns.find((c) => c.id === id)!.get(rows[row])
    expect(screen(0, 'field:F-COST')).toBe('3,5')
    expect(screen(0, 'field:F-DATE')).toBe('05/03/2024')
    expect(screen(0, 'field:F-KIND')).toBe(stateName('missing'))
    expect(screen(1, 'field:F-COST')).toBe(stateName('notApplicable'))
    expect(screen(1, 'field:F-NAME')).toBeNull()

    const out = tableData(rows, exportRecordColumns(type(), columns, resolveColumnIds(columns)), 'Proposta')
    const at = (name: string) => out.columns.findIndex((c) => c.header === name)
    expect(out.rows[0][at('Custo')]).toBe(3.5)
    expect(out.rows[0][at('Data')]).toBe('2024-03-05')
    expect(out.rows[0][at('Tipo')]).toBe('Não consta')
    expect(out.rows[1][at('Custo')]).toBe('Não se aplica')
    expect(out.rows[1][at('Proposta')]).toBeNull()
  })

  it('orders numbers and dates by what they are, not by how they are written', () => {
    const { rows, columns } = columnsOf()
    const sorted = applyGridState(rows, columns, { columnIds: resolveColumnIds(columns), sort: [{ id: 'field:F-COST', desc: false }], filters: {} }, 'pt-BR')
    expect(sorted[0].key).toBe(first)
  })

  it('keeps the words of evidence whose mark or document is gone', () => {
    useDocumentStore.setState((s) => ({ sources: s.sources.filter((x) => x.guid !== 'D1') }))
    const { rows } = columnsOf()
    expect(rows[1].passages()).toMatchObject([{ documentName: t('reports.deletedDocument'), text: TEXT.slice(0, 8) }])
  })

  /** Times are printed: what matters is that nothing grows with the square. */
  it('builds, filters and writes thousands of records', () => {
    for (const count of [500, 5000]) {
      project()
      const many: TextSource[] = []
      const contents: Record<string, string> = {}
      const all: ExtractionRecord[] = []
      for (let d = 0; d < 100; d++) {
        const selections = Array.from({ length: count / 100 }, (_, i) => ({ guid: `S${d}-${i}`, startPosition: i, endPosition: i + 8, codings: [] }))
        many.push({ guid: `D${d}`, name: `Doc ${d}`, sourceType: 'text', selections } as unknown as TextSource)
        contents[`D${d}`] = TEXT.repeat(20)
        for (const s of selections) {
          all.push({
            guid: s.guid, typeGuid: 'T', about: { kind: 'document', sourceGuid: `D${d}` }, createdAt: '2024-01-01T12:00:00Z', origin: 'manual',
            values: { 'F-NAME': { state: 'filled', values: [s.guid] }, 'F-DATE': { state: 'filled', values: ['2024-03-05'] } },
            evidence: [{ sourceGuid: `D${d}`, selectionGuid: s.guid }]
          })
        }
      }
      const kind: RecordType = { guid: 'T', name: 'T', codeGuid: '', fields: FIELDS }
      const start = performance.now()
      const rows = recordRows(kind, all, { ...context(), sources: many, sourceContents: contents })
      const columns = recordColumns(kind, { language: 'pt-BR', readOnly: false, attributes: [] })
      applyGridState(rows, columns, { columnIds: resolveColumnIds(columns), sort: [{ id: 'field:F-DATE', desc: false }], filters: { about: 'doc' } }, 'pt-BR')
      const shown = performance.now()
      tableData(rows, exportRecordColumns(kind, columns, columns.map((c) => c.id)), 'T')
      const written = performance.now()
      console.log(`records table, ${count}: ${Math.round(shown - start)} ms to build and sort, ${Math.round(written - shown)} ms to write every column`)
      expect(rows).toHaveLength(count)
      expect(written - start).toBeLessThan(count === 500 ? 2000 : 8000)
    }
  })
})

describe('the dialog', () => {
  let root: Root
  let host: HTMLDivElement
  const onClose = vi.fn()

  beforeEach(async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => { root.render(createElement(RecordsTableDialog, { typeGuid, onClose })) })
  })

  afterEach(async () => {
    await act(async () => { root.unmount() })
    host.remove()
    closeRecordWindows()
  })

  const rows = () => [...host.querySelectorAll<HTMLElement>('.labiia-grid-body-row')]
  const heading = () => [...host.querySelectorAll('[role="columnheader"]')].map((h) => h.textContent)
  const cell = (row: number, column: string) =>
    rows()[row].querySelectorAll<HTMLElement>('[role="gridcell"]')[heading().indexOf(column) - 1]
  const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!
  const fire = async (target: Element, event: Event) => { await act(async () => { target.dispatchEvent(event) }) }
  const click = (target: Element) => fire(target, new MouseEvent('click', { bubbles: true }))
  const set = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const write = async (row: number, column: string, value: string) => {
    await fire(cell(row, column), new MouseEvent('dblclick', { bubbles: true }))
    const input = host.querySelector<HTMLInputElement>('.labiia-grid-editor')!
    await set(input, value)
    await fire(input, new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  }
  const valueOf = (guid: string, field: string) => records().find((r) => r.guid === guid)!.values[field]
  const selectAll = () => fire(host.querySelector('[role="grid"]')!, new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }))

  it('saves what is typed, and says why what does not fit was not saved', async () => {
    await write(1, 'Data', '07/04/2023')
    expect(valueOf(second, 'F-DATE')).toEqual({ state: 'filled', values: ['2023-04-07'] })
    await write(1, 'Custo', 'caro')
    expect(valueOf(second, 'F-COST')).toEqual({ state: 'notApplicable' })
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('Custo')
    await write(1, 'Custo', '1,25')
    expect(valueOf(second, 'F-COST')).toEqual({ state: 'filled', values: ['1.25'] })
    await write(1, 'Custo', '')
    expect(valueOf(second, 'F-COST')).toBeUndefined()
  })

  it('pastes a block as one change', async () => {
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    await fire(cell(0, 'Proposta'), new MouseEvent('mousedown', { bubbles: true }))
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'Um\nDois', setData: () => {} } })
    const before = useLabiiaState.getState().events.length
    await fire(grid, event)
    expect([valueOf(first, 'F-NAME'), valueOf(second, 'F-NAME')]).toEqual([
      { state: 'filled', values: ['Um'] }, { state: 'filled', values: ['Dois'] }
    ])
    expect(useLabiiaState.getState().events).toHaveLength(before + 1)
  })

  it('marks the selected records as not stated, or empties the field', async () => {
    await selectAll()
    await click(button(stateName('missing')))
    expect([valueOf(first, 'F-NAME'), valueOf(second, 'F-NAME')]).toEqual([{ state: 'missing' }, { state: 'missing' }])
    await click(button(t('labiia.records.table.empty_field')))
    expect([valueOf(first, 'F-NAME'), valueOf(second, 'F-NAME')]).toEqual([undefined, undefined])
  })

  it('merges the selected records, asking about the fields in which they differ', async () => {
    await selectAll()
    await click(button(t('labiia.records.table.merge')))
    // "Custo" differs (3.5 and "does not apply"); the others don't.
    const groups = [...document.querySelectorAll('fieldset legend')].map((l) => l.textContent)
    expect(groups).toEqual([t('labiia.records.table.mergeKeep'), 'Custo'])
    await click(button(t('labiia.records.table.mergeConfirm')))
    expect(records()).toHaveLength(1)
    expect(records()[0].evidence).toHaveLength(3)
    expect(records()[0].values['F-COST']).toEqual({ state: 'filled', values: ['3.5'] })
  })

  it('deletes the selected records after asking', async () => {
    await selectAll()
    await click(button(t('labiia.records.table.delete')))
    expect(records()).toHaveLength(2)
    await click(button(t('common.delete')))
    expect(records()).toHaveLength(0)
    expect(useDocumentStore.getState().sources.flatMap((s) => s.selections)).toEqual([])
  })

  it('opens a record, and is for reading only while someone else has the project', async () => {
    await fire(cell(0, t('labiia.records.table.col.about')), new MouseEvent('dblclick', { bubbles: true }))
    expect(useRecordsUi.getState().form).toMatchObject({ kind: 'edit', recordGuid: first })
    await act(async () => { useProjectStore.setState({ checkoutMarker: { userName: 'Outra', checkedOutAt: '' } as never }) })
    await fire(cell(0, 'Proposta'), new MouseEvent('dblclick', { bubbles: true }))
    expect(host.querySelector('.labiia-grid-editor')).toBeNull()
    expect(button(t('labiia.records.table.newRecord')).disabled).toBe(true)
  })
})

/** The times are printed: the first drawing and a filled field, on screen. */
describe('the dialog with many records', () => {
  it('draws only the rows in view', async () => {
    for (const count of [500, 5000]) {
      setUp()
      const base = records()[0]
      useLabiiaState.setState((s) => ({ data: { ...s.data, records: Array.from({ length: count }, (_, i) => ({ ...base, guid: `R${i}` })) } }))
      const host = document.createElement('div')
      document.body.appendChild(host)
      const root = createRoot(host)
      let start = performance.now()
      await act(async () => { root.render(createElement(RecordsTableDialog, { typeGuid, onClose: () => {} })) })
      const drawn = performance.now() - start
      start = performance.now()
      await act(async () => { host.querySelector('[role="grid"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true })) })
      await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === stateName('missing'))!.click() })
      console.log(`records dialog, ${count}: ${Math.round(drawn)} ms first drawing, ${Math.round(performance.now() - start)} ms to select all and fill one field`)
      expect(records().every((r) => r.values['F-NAME']?.state === 'missing')).toBe(true)
      expect(host.querySelectorAll('.labiia-grid-body-row').length).toBeLessThan(100)
      await act(async () => { root.unmount() })
      host.remove()
    }
  })
})
