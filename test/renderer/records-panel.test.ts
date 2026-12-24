// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))

import { i18n, t } from '../../src/renderer/i18n'
import type { Code, TextSource } from '../../src/renderer/models/types'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { tagsOf } from '../../src/renderer/labiia/attributes/subjects'
import { createRecord, createRecordType, deleteRecordType, setFieldValues } from '../../src/renderer/labiia/records/edit'
import { isProblem, readValue, showValue } from '../../src/renderer/labiia/records/field-values'
import { draftProblems, recordsNotFitting, recordsUsing, copiedFields, movedField } from '../../src/renderer/labiia/records/record-type-model'
import { lostWith, panelRows, RECORDS_DRAG_TYPE } from '../../src/renderer/labiia/records/records-panel-model'
import {
  closeRecordWindows, keepDraft, openNewRecord, openRecord, openRecordsTable, recordsPanelShown, takeWaitingForm, useRecordsUi
} from '../../src/renderer/labiia/records/records-store'
import { planToCharacteristic, takes } from '../../src/renderer/labiia/records/to-characteristic'
import { RecordsPanel } from '../../src/renderer/labiia/records/RecordsPanel'
import { RecordForm } from '../../src/renderer/labiia/records/RecordForm'
import { RecordTypeDialog } from '../../src/renderer/labiia/records/RecordTypeDialog'
import { ToCharacteristicDialog } from '../../src/renderer/labiia/records/ToCharacteristicDialog'
import { EMPTY_DATA, type ExtractionRecord, type FieldDef, type RecordType } from '../../src/renderer/labiia/state/model'
import { labiiaData, loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { usePendingSelectionStore } from '../../src/renderer/stores/pending-selection-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FIELDS: FieldDef[] = [
  { guid: 'F-NAME', name: 'Proposta', type: 'text', cardinality: 'one' },
  { guid: 'F-DATE', name: 'Data', type: 'date', cardinality: 'one' },
  { guid: 'F-COST', name: 'Custo', type: 'numeric', cardinality: 'one' },
  { guid: 'F-KIND', name: 'Tipo', type: 'list', listOptions: ['Lei', 'Programa'], cardinality: 'many' }
]
const TEXT = 'A Ana propôs uma lei em 2024. Depois pediu um programa.'
const doc = (guid: string, name: string): TextSource => ({ guid, name, sourceType: 'text', selections: [] }) as unknown as TextSource

function open(): void {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes([{ guid: SYSTEM_ROOT_GUID.cases, name: 'Casos', isCodable: false, children: [
    { guid: 'ANA', name: 'Ana', isCodable: true, children: [] } as Code
  ] }])
  useDocumentStore.setState({ sources: [doc('D1', 'Entrevista 1'), doc('D2', 'Entrevista 2')], sourceContents: { D1: TEXT, D2: TEXT }, folders: [], sourceFolder: {}, viewedDocumentGuid: null })
  useTagStore.setState({ categories: [{ guid: 'CUSTO', name: 'Custo', type: 'numeric' }], tags: [] })
  loadLabiiaState(undefined)
  closeRecordWindows()
  useRecordsUi.setState({ closed: false })
  usePendingSelectionStore.getState().setSelection(null)
  startUndoAfresh()
}

const passage = (sourceGuid: string, start: number, end: number) => ({ kind: 'text' as const, sourceGuid, startCp: start, endCp: end, selectedText: TEXT.slice(start, end) })
const about = (sourceGuid: string) => ({ kind: 'document' as const, sourceGuid })
const filled = (...values: string[]) => ({ state: 'filled' as const, values })
const newType = (): string => createRecordType({ name: 'Propostas', fields: FIELDS })!
const records = (): ExtractionRecord[] => labiiaData().records

let root: Root | null = null
let host: HTMLElement

function render(element: Parameters<Root['render']>[0]): void {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(element))
}

const $ = <T extends Element = HTMLElement>(selector: string): T | null => document.body.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string): T[] => [...document.body.querySelectorAll<T>(selector)]
const button = (label: string): HTMLButtonElement => $$<HTMLButtonElement>('button').find((b) => b.textContent?.trim() === label)!
const click = (el: Element, init: MouseEventInit = {}): void => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init })) })
const key = (el: Element, name: string, init: KeyboardEventInit = {}): void => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init })) })
function typeIn(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  act(() => {
    el.focus()
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const blur = (): void => act(() => { (document.activeElement as HTMLElement).blur() })
/** Lets the pause that ends an Undo step pass. */
const settle = (): void => { act(() => { vi.advanceTimersByTime(1000) }) }

beforeEach(async () => {
  vi.useFakeTimers()
  await i18n.changeLanguage('pt-BR')
  open()
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('what a field says', () => {
  const [, date, cost, kind] = FIELDS

  it('writes and reads dates and numbers as the screen does, and stores them one way', () => {
    expect(showValue(date, filled('2024-03-09'), 'pt-BR')).toBe('09/03/2024')
    expect(showValue(date, filled('2024-03-09'), 'en-US')).toBe('03/09/2024')
    expect(showValue(date, filled('2024-03'), 'pt-BR')).toBe('03/2024')
    expect(readValue(date, '09/03/2024', 'pt-BR')).toEqual(filled('2024-03-09'))
    expect(readValue(date, '03/09/2024', 'en-US')).toEqual(filled('2024-03-09'))
    expect(showValue(cost, filled('1234.5'), 'pt-BR')).toBe('1234,5')
    expect(readValue(cost, '1.234,5', 'pt-BR')).toEqual(filled('1234.5'))
    expect(readValue(cost, '1,234.5', 'en-US')).toEqual(filled('1234.5'))
  })

  it('keeps "not stated", "does not apply" and an empty field apart, whatever language says them', () => {
    expect(readValue(cost, '', 'pt-BR')).toBeUndefined()
    expect(readValue(cost, 'No consta', 'pt-BR')).toEqual({ state: 'missing' })
    expect(readValue(cost, 'not applicable', 'pt-BR')).toEqual({ state: 'notApplicable' })
    expect(showValue(cost, { state: 'missing' }, 'pt-BR')).toBe('Não consta')
    expect(showValue(cost, { state: 'notApplicable' }, 'pt-BR')).toBe('Não se aplica')
    expect(showValue(cost, undefined, 'pt-BR')).toBe('')
  })

  it('says why a value cannot go in', () => {
    for (const [field, text] of [[date, '31/02/2024'], [cost, 'muito'], [kind, 'Decreto']] as const) {
      expect(isProblem(readValue(field, text, 'pt-BR'))).toBe(true)
    }
    expect(readValue(kind, 'lei; Programa; Lei', 'pt-BR')).toEqual(filled('Lei', 'Programa'))
  })
})

describe('the rows of the panel', () => {
  const type: RecordType = { guid: 'T', name: 'Propostas', codeGuid: 'C', fields: FIELDS }
  const record = (guid: string, sourceGuid: string | undefined, name: string, evidence: string[] = []): ExtractionRecord => ({
    guid, typeGuid: 'T', ...(sourceGuid ? { about: about(sourceGuid) } : {}), values: { 'F-NAME': filled(name) },
    evidence: evidence.map((s) => ({ sourceGuid: s, selectionGuid: `${guid}-${s}` })), createdAt: guid, origin: 'manual'
  })
  const names: Record<string, string> = { D1: 'Zélia', D2: 'Álvaro' }
  const list = [record('r1', 'D1', 'ônibus grátis', ['D2']), record('r2', 'D2', 'creche'), record('r3', undefined, 'parque')]
  const rows = (filter: { search?: string; documentGuid?: string; collapsed?: string[] }) =>
    panelRows([type], list, {
      search: filter.search ?? '', documentGuid: filter.documentGuid, collapsed: new Set(filter.collapsed),
      nameOf: (a) => (a?.kind === 'document' ? names[a.sourceGuid] : ''), language: 'pt-BR'
    }).map((r) => r.key)

  it('orders records by whom they are about, those about nobody last', () => {
    expect(rows({})).toEqual(['T', 'r2', 'r1', 'r3'])
    expect(rows({ collapsed: ['T'] })).toEqual(['T'])
  })

  it('searches names and values without accents, even inside a folded type', () => {
    expect(rows({ search: 'onibus', collapsed: ['T'] })).toEqual(['T', 'r1'])
    expect(rows({ search: 'alvaro' })).toEqual(['T', 'r2'])
    expect(rows({ search: 'nada disso' })).toEqual([])
  })

  it('counts as of a document what is about it or has evidence in it', () => {
    expect(rows({ documentGuid: 'D2' })).toEqual(['T', 'r2', 'r1'])
    expect(rows({ documentGuid: 'D1' })).toEqual(['T', 'r1'])
  })

  it('says what goes with the records deleted', () => {
    expect(lostWith(list.slice(0, 2))).toEqual({ records: 2, passages: 1, values: 2 })
  })
})

describe('the rules of a type', () => {
  const stored = (values: ExtractionRecord['values']): ExtractionRecord => ({ guid: 'r', typeGuid: 'T', values, evidence: [], createdAt: '', origin: 'manual' })

  it('refuses a type without names or a list without options', () => {
    expect(draftProblems('', [{ guid: '1', name: 'a', type: 'list', cardinality: 'one' }, { guid: '2', name: 'A ', type: 'text', cardinality: 'one' }]).sort())
      .toEqual(['name', 'options', 'sameField'])
    expect(draftProblems('P', FIELDS)).toEqual([])
  })

  it('counts what a change of kind leaves unfit, and what says nothing is fine', () => {
    const list = [stored({ 'F-NAME': filled('dois mil') }), stored({ 'F-NAME': filled('12.5') }), stored({ 'F-NAME': { state: 'missing' } }), stored({})]
    expect(recordsUsing(list, 'T', 'F-NAME')).toBe(3)
    expect(recordsNotFitting(list, 'T', { ...FIELDS[0], type: 'numeric' })).toBe(1)
    expect(recordsNotFitting(list, 'T', FIELDS[0])).toBe(0)
    expect(recordsNotFitting([stored({ 'F-NAME': filled('a', 'b') })], 'T', FIELDS[0])).toBe(1)
  })

  it('copies only the fields it does not have, with guids of their own', () => {
    let n = 0
    const copied = copiedFields([FIELDS[0]], FIELDS, () => `new-${++n}`)
    expect(copied.map((f) => f.guid)).toEqual(['F-NAME', 'new-1', 'new-2', 'new-3'])
    expect(movedField(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  })
})

describe('copying a field to a characteristic', () => {
  const [, , cost] = FIELDS
  const rec = (sourceGuid: string | undefined, value?: ExtractionRecord['values'][string]): ExtractionRecord => ({
    guid: Math.random().toString(), typeGuid: 'T', ...(sourceGuid ? { about: about(sourceGuid) } : {}),
    values: value ? { 'F-COST': value } : {}, evidence: [], createdAt: '', origin: 'manual'
  })
  const target = (values: [string, string[]][] = [], many = false) => ({
    guid: 'CUSTO', many, absent: {}, known: new Map<string, string>(),
    values: new Map(values.map(([id, v]) => [`document\u0000${id}`, v]))
  })

  it('leaves out a subject whose records disagree, and counts what it replaces', () => {
    const plan = planToCharacteristic([rec('D1', filled('1')), rec('D1', filled('2')), rec('D2', filled('3')), rec(undefined, filled('4')), rec('D3')], cost, target([['D2', ['9']]]))
    expect(plan).toMatchObject({ conflicting: 1, replaced: 1, noSubject: 1, empty: 1 })
    expect(plan.edits).toHaveLength(1)
  })

  it('adds to an attribute of several values, and never wipes a value with "not stated"', () => {
    const many = planToCharacteristic([rec('D1', filled('2'))], cost, target([['D1', ['1']]], true))
    expect(many.edits[0].change).toEqual({ kind: 'set', values: ['1', '2'], newOptions: [] })
    const absent = planToCharacteristic([rec('D1', { state: 'missing' }), rec('D2', { state: 'notApplicable' })], cost, target([['D1', ['1']]]))
    expect(absent.unchanged).toBe(1)
    expect(absent.edits.map((e) => e.change)).toEqual([{ kind: 'absent', state: 'notApplicable' }])
  })

  it('matches the kind of the attribute, and leaves yes-or-no alone', () => {
    expect(takes({ type: 'numeric' }, 'numeric')).toBe(true)
    expect(takes({ type: 'numeric' }, 'text')).toBe(false)
    expect(takes({ type: 'list', boolean: true }, 'list')).toBe(false)
  })

  it('makes the attribute and gives the values in one step of Undo', () => {
    const type = newType()
    createRecord({ typeGuid: type, about: about('D1'), values: { 'F-KIND': filled('Lei') } })
    settle()
    render(createElement(ToCharacteristicDialog, { typeGuid: type, onClose: () => {} }))
    act(() => {
      const field = $<HTMLSelectElement>('select')!
      field.value = 'F-KIND'
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })
    click(button(t('labiia.records.copy.apply')))
    const made = useTagStore.getState().categories.find((c) => c.name === 'Tipo')!
    expect(made.listOptions).toEqual(['Lei', 'Programa'])
    expect(tagsOf(about('D1')).map((tag) => tag.value)).toEqual(['Lei'])
    settle()
    act(() => useUndoStore.getState().undo())
    expect(useTagStore.getState().categories.map((c) => c.name)).toEqual(['Custo'])
  })
})

describe('what is open', () => {
  it('asks for a type first when there is none, and takes up the request after', () => {
    openNewRecord({ about: about('D1') })
    expect(useRecordsUi.getState().form).toBeNull()
    expect(useRecordsUi.getState().types?.then).toEqual({ about: about('D1') })
    openRecordsTable()
    expect(useRecordsUi.getState().table).toBeNull()
  })

  it('shows the panel by itself with the first type, unless closed', () => {
    expect(recordsPanelShown({ closed: false, opened: false }, false)).toBe(false)
    expect(recordsPanelShown({ closed: false, opened: false }, true)).toBe(true)
    expect(recordsPanelShown({ closed: true, opened: false }, true)).toBe(false)
  })

  it('does not throw away a half-filled record without asking', () => {
    const type = newType()
    const other = createRecord({ typeGuid: type })!
    openNewRecord({ typeGuid: type })
    useRecordsUi.setState({ draftDirty: true })
    openRecord(other)
    expect(useRecordsUi.getState().form?.kind).toBe('new')
    keepDraft()
    expect(useRecordsUi.getState().waiting).toBeNull()
    openRecord(other)
    takeWaitingForm()
    expect(useRecordsUi.getState().form).toMatchObject({ kind: 'edit', recordGuid: other })
  })

  it('opens nothing for changing a project held by someone else', () => {
    newType()
    closeRecordWindows()
    useProjectStore.setState({ checkoutMarker: { userName: 'outra pessoa' } as never })
    openNewRecord()
    expect(useRecordsUi.getState().form).toBeNull()
    useProjectStore.setState({ checkoutMarker: null })
  })
})

describe('the form', () => {
  const show = (): void => render(createElement(() => {
    const form = useRecordsUi((s) => s.form)
    return form ? createElement(RecordForm, { key: form.key, form }) : null
  }))
  const input = (name: string): HTMLInputElement => {
    const field = $$('.labiia-records-value').find((v) => v.querySelector('.labiia-records-fieldname')?.textContent === name)!
    return field.querySelector('input, textarea')!
  }

  it('makes the record only on Create, with its evidence, in one step of Undo', () => {
    const type = newType()
    settle()
    openNewRecord({ typeGuid: type, selection: passage('D1', 2, 5) })
    show()
    act(() => usePendingSelectionStore.getState().setSelection(passage('D2', 0, 5)))
    click(button(t('labiia.records.form.addSelected')))
    typeIn(input('Proposta'), 'uma lei')
    blur()
    expect(records()).toHaveLength(0)
    click(button(t('labiia.records.form.create')))
    expect(records()).toHaveLength(1)
    expect(records()[0]).toMatchObject({ about: about('D1'), values: { 'F-NAME': filled('uma lei') } })
    expect(records()[0].evidence.map((e) => [e.sourceGuid, e.text])).toEqual([['D1', 'Ana'], ['D2', 'A Ana']])
    expect(useRecordsUi.getState().form?.kind).toBe('edit')
    settle()
    act(() => useUndoStore.getState().undo())
    expect(records()).toHaveLength(0)
    expect(useDocumentStore.getState().sources.every((s) => s.selections.length === 0)).toBe(true)
    // The record the form showed is gone: it closes.
    expect(useRecordsUi.getState().form).toBeNull()
  })

  it('saves each field on leaving it, and keeps on screen what cannot be saved', () => {
    const type = newType()
    const guid = createRecord({ typeGuid: type })!
    settle()
    openRecord(guid)
    show()
    typeIn(input('Custo'), '1.234,5')
    blur()
    expect(records()[0].values['F-COST']).toEqual(filled('1234.5'))
    settle()
    typeIn(input('Data'), '31/02/2024')
    blur()
    expect(records()[0].values['F-DATE']).toBeUndefined()
    expect(input('Data').value).toBe('31/02/2024')
    expect($('[role="alert"]')?.textContent).toContain('31/02/2024')
    act(() => useUndoStore.getState().undo())
    expect(records()[0].values['F-COST']).toBeUndefined()
    expect(input('Custo').value).toBe('')
  })

  it('marks "not stated" and takes it back', () => {
    const type = newType()
    openRecord(createRecord({ typeGuid: type })!)
    show()
    const mark = (): HTMLButtonElement => $<HTMLButtonElement>(`button[aria-label="Custo: ${t('labiia.records.state.missing')}"]`)!
    click(mark())
    expect(records()[0].values['F-COST']).toEqual({ state: 'missing' })
    expect(mark().getAttribute('aria-pressed')).toBe('true')
    click(mark())
    expect(records()[0].values['F-COST']).toBeUndefined()
  })

  it('gives the typed text back on Escape, and asks before dropping a new record', () => {
    const type = newType()
    openNewRecord({ typeGuid: type })
    show()
    typeIn(input('Proposta'), 'rascunho')
    key(input('Proposta'), 'Escape')
    expect(input('Proposta').value).toBe('')
    typeIn(input('Proposta'), 'rascunho')
    blur()
    click($(`button[aria-label="${t('common.close')}"]`)!)
    expect(useRecordsUi.getState().form).not.toBeNull()
    click(button(t('labiia.records.form.discard')))
    expect(useRecordsUi.getState().form).toBeNull()
    expect(records()).toHaveLength(0)
  })

  it('closes without error when the type goes', () => {
    const type = newType()
    openNewRecord({ typeGuid: type })
    show()
    act(() => deleteRecordType(type))
    expect(useRecordsUi.getState().form).toBeNull()
  })
})

describe('the type editor', () => {
  it('says how many records lose a value before a field is taken out', () => {
    const type = newType()
    createRecord({ typeGuid: type, values: { 'F-NAME': filled('a') } })
    render(createElement(RecordTypeDialog, { typeGuid: type }))
    click($(`button[aria-label="${t('labiia.records.type.remove', { name: 'Proposta' })}"]`)!)
    expect($('.labiia-records-field.removed')?.textContent).toContain(t('labiia.records.type.removeUsed', { count: 1 }))
    expect(labiiaData().recordTypes[0].fields).toHaveLength(4)
    click(button(t('common.save')))
    expect(labiiaData().recordTypes[0].fields.map((f) => f.guid)).toEqual(['F-DATE', 'F-COST', 'F-KIND'])
    expect(records()[0].values).toEqual({})
  })

  it('makes a type and goes on to the record that was asked for', () => {
    render(createElement(RecordTypeDialog, { then: { about: about('D1') } }))
    typeIn($<HTMLInputElement>('.labiia-records-dialog input')!, 'Eventos')
    click(button(t('common.create')))
    expect(labiiaData().recordTypes.map((x) => [x.name, x.fields.length])).toEqual([['Eventos', 0]])
    expect(useRecordsUi.getState().form).toMatchObject({ kind: 'new', about: about('D1') })
  })
})

describe('the panel', () => {
  const tree = (): HTMLElement => $('[role="tree"]')!
  const rows = (): HTMLElement[] => $$('.labiia-record-row.record')

  function fill(): [string, string] {
    const type = newType()
    const a = createRecord({ typeGuid: type, about: about('D1'), values: { 'F-COST': filled('1') } })!
    const b = createRecord({ typeGuid: type, about: about('D2'), values: { 'F-COST': filled('2') } })!
    render(createElement(RecordsPanel, {}))
    return [a, b]
  }

  it('lists the records under their type with whom they are about', () => {
    fill()
    expect(rows().map((r) => r.querySelector('.labiia-record-name')!.textContent)).toEqual(['Entrevista 1', 'Entrevista 2'])
    expect(rows()[0].querySelector('.labiia-record-about')!.textContent).toBe('Custo: 1')
    expect($('.labiia-record-row.type')!.getAttribute('aria-expanded')).toBe('true')
  })

  it('merges two records chosen with Ctrl+click, asking about what disagrees', () => {
    const [a] = fill()
    click(rows()[0])
    click(rows()[1], { ctrlKey: true })
    click(button(t('labiia.records.merge.apply')))
    expect($('[role="dialog"]')!.textContent).toContain(t('labiia.records.merge.conflict', { name: 'Custo' }))
    const radios = $$<HTMLInputElement>('input[name="labiia-record-field-F-COST"]')
    click(radios[1])
    click($$<HTMLButtonElement>('.modal-actions button')[1])
    expect(records().map((r) => r.guid)).toEqual([a])
    expect(records()[0].values['F-COST']).toEqual(filled('2'))
  })

  it('opens with Enter, deletes with Delete only after confirming, and drags the guids', () => {
    const [a] = fill()
    click(rows()[0])
    key(tree(), 'Enter')
    expect(useRecordsUi.getState().form).toMatchObject({ kind: 'edit', recordGuid: a })
    const data = new Map<string, string>()
    const drag = Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer: { setData: (k: string, v: string) => data.set(k, v) } })
    act(() => { rows()[0].dispatchEvent(drag) })
    expect(JSON.parse(data.get(RECORDS_DRAG_TYPE)!)).toEqual([a])
    key(tree(), 'Delete')
    expect(records()).toHaveLength(2)
    click($$<HTMLButtonElement>('.modal-actions button')[1])
    expect(records()).toHaveLength(1)
  })

  it('changes nothing while the project is held by someone else', () => {
    fill()
    act(() => { useProjectStore.setState({ checkoutMarker: { userName: 'outra pessoa' } as never }) })
    click(rows()[0])
    key(tree(), 'Delete')
    expect($('[role="dialog"]')).toBeNull()
    expect($<HTMLButtonElement>('.panel-header-add')!.disabled).toBe(true)
    expect(records()).toHaveLength(2)
    act(() => { useProjectStore.setState({ checkoutMarker: null }) })
  })
})

describe('many records', () => {
  for (const count of [500, 5000]) {
    it(`draws only the rows in view with ${count} records`, () => {
      vi.useRealTimers()
      const type: RecordType = { guid: 'T', name: 'Propostas', codeGuid: 'C', fields: FIELDS }
      const sources = Array.from({ length: 1000 }, (_, i) => doc(`D${i}`, `Entrevista ${i}`))
      useDocumentStore.setState({ sources })
      const many: ExtractionRecord[] = Array.from({ length: count }, (_, i) => ({
        guid: `r${i}`, typeGuid: 'T', about: about(`D${i % 1000}`), values: { 'F-NAME': filled(`proposta ${i}`), 'F-COST': filled(String(i)) },
        evidence: [{ sourceGuid: `D${i % 1000}`, selectionGuid: `s${i}` }], createdAt: String(i), origin: 'manual'
      }))
      useLabiiaState.setState({ data: { ...EMPTY_DATA, recordTypes: [type], records: many } })
      const time = (label: string, run: () => void): number => {
        const from = performance.now()
        run()
        const ms = performance.now() - from
        console.log(`${count} records · ${label}: ${ms.toFixed(0)} ms`)
        return ms
      }
      const filter = { search: '', collapsed: new Set<string>(), nameOf: () => 'x', language: 'pt-BR' }
      time('rows (rules)', () => panelRows([type], many, filter))
      time('search (rules)', () => panelRows([type], many, { ...filter, search: 'proposta 4' }))
      expect(time('first drawing', () => render(createElement(RecordsPanel, {})))).toBeLessThan(5000)
      expect($$('.labiia-record-row').length).toBeLessThanOrEqual(200)
      time('select a record', () => click($$('.labiia-record-row.record')[0]))
      time('arrow down', () => key($('[role="tree"]')!, 'ArrowDown'))
      time('one field changed', () => act(() => { setFieldValues([{ recordGuid: 'r0', fieldGuid: 'F-NAME', value: filled('outra') }]) }))
    })
  }
})
