// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }))

import { i18n, t } from '../../src/renderer/i18n'
import type { Code, TextSource } from '../../src/renderer/models/types'
import { AttributeGridDialog } from '../../src/renderer/labiia/attributes/AttributeGrid'
import { closeAttributeGrid, openAttributeGrid } from '../../src/renderer/labiia/attributes/attribute-grid-store'
import { assignMany, valuesOf } from '../../src/renderer/labiia/attributes/subjects'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'

// The attribute grid as the person works it: a cell typed into, a value that
// doesn't fit, a new value of a closed list, a project open for reading, and
// a spreadsheet whose differences are seen before they are applied.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
const importTextFile = vi.fn()

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  ;(window as unknown as { api: unknown }).api = { importTextFile, showMessage: vi.fn() }
  invoke.mockReset().mockResolvedValue(undefined)
  importTextFile.mockReset()
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null })
  useCodeStore.getState().setCodes([])
  useDocumentStore.setState({
    sources: ['Ana', 'Bia'].map((name, i) => ({ guid: `D${i}`, name, sourceType: 'text', selections: [] }) as unknown as TextSource),
    sourceContents: {}, folders: [], sourceFolder: {}
  })
  useTagStore.setState({
    tags: [],
    categories: [
      { guid: 'AGE', name: 'Idade', type: 'numeric' },
      { guid: 'REGION', name: 'Região', type: 'list', listOptions: ['Norte', 'Sul'] }
    ]
  })
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
  assignMany([{ ref: { kind: 'document', sourceGuid: 'D0' }, categoryGuid: 'AGE', value: '30' }])
  openAttributeGrid()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(AttributeGridDialog)) })
})

afterEach(async () => {
  await act(async () => { root.unmount() })
  host.remove()
  closeAttributeGrid()
})

const rows = () => [...host.querySelectorAll<HTMLElement>('.labiia-grid-body-row')]
const heading = () => [...host.querySelectorAll('[role="columnheader"]')].map((h) => h.textContent)
/** The cell of a row under a heading, in the first grid on screen. */
const cell = (row: number, column: string) =>
  rows()[row].querySelectorAll<HTMLElement>('[role="gridcell"]')[heading().indexOf(column) - 1]
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!
const fire = async (target: Element, event: Event) => { await act(async () => { target.dispatchEvent(event) }) }
const click = (target: Element) => fire(target, new MouseEvent('click', { bubbles: true }))
const key = (target: Element, k: string) => fire(target, new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const set = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const type = async (row: number, column: string, value: string) => {
  await fire(cell(row, column), new MouseEvent('dblclick', { bubbles: true }))
  const input = host.querySelector<HTMLInputElement>('.labiia-grid-editor')!
  await set(input, value)
  await key(input, 'Enter')
}
const ages = (guid: string) => valuesOf({ kind: 'document', sourceGuid: guid }).get('AGE') ?? []

describe('the grid', () => {
  it('has a row for each document and a column for each attribute', () => {
    expect(rows()).toHaveLength(2)
    expect(heading()).toEqual(expect.arrayContaining([t('labiia.attributes.name'), t('labiia.attributes.folder'), 'Idade', 'Região']))
    expect(cell(0, 'Idade').textContent).toBe('30')
  })

  it('saves what is typed, and says why what does not fit was not saved', async () => {
    await type(1, 'Idade', '41')
    expect(ages('D1')).toEqual(['41'])
    await type(1, 'Idade', 'quarenta')
    expect(ages('D1')).toEqual(['41'])
    const said = host.querySelector('[role="alert"]')!.textContent
    expect(said).toContain('Bia · Idade')
    expect(said).toContain(t('labiia.attributes.invalidNumber', { text: 'quarenta' }))
  })

  it('asks before a closed list gets a new value', async () => {
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    await fire(cell(0, 'Região'), new MouseEvent('mousedown', { bubbles: true }))
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'Leste\nSul', setData: () => {} } })
    expect(document.activeElement).toBe(grid)
    await fire(grid, event)
    expect(valuesOf({ kind: 'document', sourceGuid: 'D0' }).get('REGION')).toBeUndefined()
    await click(button(t('labiia.attributes.addOptions')))
    expect(useTagStore.getState().categories[1].listOptions).toEqual(['Norte', 'Sul', 'Leste'])
    expect(valuesOf({ kind: 'document', sourceGuid: 'D1' }).get('REGION')).toEqual(['Sul'])
    expect(useLabiiaState.getState().events).toHaveLength(1)
  })

  it('fills the selected rows with one value', async () => {
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    await fire(grid, new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }))
    const input = host.querySelector<HTMLInputElement>(`input[aria-label="${t('labiia.attributes.fillValue')}"]`)!
    await set(input, '50')
    await click(button(t('labiia.attributes.fill')))
    expect([ages('D0'), ages('D1')]).toEqual([['50'], ['50']])
    expect(useLabiiaState.getState().events).toMatchObject([{ action: 'fill', counts: { subjects: 2 } }])
  })

  it('offers cases only when the project has them', async () => {
    const kinds = () => [...host.querySelectorAll('.segmented button')].map((b) => b.textContent)
    expect(kinds()).toEqual([t('labiia.attributes.documents')])
    await act(async () => {
      useCodeStore.getState().setCodes([{ guid: SYSTEM_ROOT_GUID.cases, name: 'Casos', isCodable: false, color: '#000000', children: [
        { guid: 'P1', name: 'Carlos', isCodable: true, color: '#000000', children: [] }
      ] } as Code])
    })
    await click(button(t('labiia.attributes.cases')))
    expect(rows()).toHaveLength(1)
    expect(cell(0, t('labiia.attributes.name')).textContent).toBe('Carlos')
  })

  it('is for reading only while someone else has the project', async () => {
    await act(async () => { useProjectStore.setState({ checkoutMarker: { userName: 'Outra', checkedOutAt: '' } as never }) })
    await fire(cell(0, 'Idade'), new MouseEvent('dblclick', { bubbles: true }))
    expect(host.querySelector('.labiia-grid-editor')).toBeNull()
    expect(button(t('labiia.attributes.newAttribute')).disabled).toBe(true)
    expect(host.textContent).toContain(t('labiia.attributes.readOnly'))
  })

  it('shows the differences of a spreadsheet before applying them', async () => {
    importTextFile.mockResolvedValue([{ name: 'dados.csv', extension: 'csv', content: '', sheetToken: 'T' }])
    invoke.mockImplementation(async (command: string) => command === 'labiia_sheet_read'
      ? { kind: 'delimited', rows: [['labiia_id', 'Nome', 'Idade'], ['D0', 'Ana', '31'], ['D1', 'Bia', '22']], sheets: [], sheet: 0 }
      : undefined)
    await click(button(t('labiia.attributes.update')))
    await click(button(t('labiia.attributes.chooseFile')))
    expect(host.textContent).toContain(t('labiia.attributes.differences', { count: 2 }))
    expect(ages('D0')).toEqual(['30'])
    await click(button(t('labiia.attributes.apply', { count: 2 })))
    expect([ages('D0'), ages('D1')]).toEqual([['31'], ['22']])
    expect(invoke).toHaveBeenCalledWith('labiia_sheet_release', { token: 'T' })
  })
})

describe('what the open grid belongs to', () => {
  const grid = () => host.querySelector('[role="grid"]')

  it('closes when another project is opened, and stays on a save under another name', async () => {
    await act(async () => { useProjectStore.getState().setFilePath('C:/copy.qdpx') })
    expect(grid()).not.toBeNull()
    await act(async () => {
      useProjectStore.getState().loadProject({ name: 'Q', origin: '', users: [], filePath: 'C:/q.qdpx' })
    })
    expect(grid()).toBeNull()
  })

  it('leaves Escape to a field, instead of closing with what was typed in it', async () => {
    await click(button(t('labiia.tables.filters')))
    await key(host.querySelector('input[type="search"]')!, 'Escape')
    expect(grid()).not.toBeNull()
    await key(grid()!, 'Escape')
    expect(grid()).toBeNull()
  })
})
