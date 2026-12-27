// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import { SYSTEM_ROOT_GUID, analyticCodes } from '../../src/renderer/labiia/system-codes'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { CasesPanel } from '../../src/renderer/labiia/cases/CasesPanel'
import { CASES_DRAG_TYPE } from '../../src/renderer/labiia/cases/drag'
import { casesPanelShown, closeCasesPanel, toggleCasesPanel, useCasesPanel } from '../../src/renderer/labiia/cases/cases-panel-store'
import { caseIndex, createTraits, homonyms, listedCases, lostWith } from '../../src/renderer/labiia/cases/cases-panel-model'
import {
  createCase, deleteCases, markSpeech, mergeCases, projectCases, setCaseAliases, setCaseRole, setWholeDocuments
} from '../../src/renderer/labiia/cases/edit'
import { installCodeHistory } from '../../src/renderer/labiia/code-history-store'
import { useHistoryState, emptyHistory } from '../../src/renderer/labiia/code-history-model'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { flattenCodes } from '../../src/renderer/utils/code-tree'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useQueryStore } from '../../src/renderer/stores/query-store'
import { useRecentCodesStore } from '../../src/renderer/stores/recent-codes-store'
import { usePendingSelectionStore } from '../../src/renderer/stores/pending-selection-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import { useAttributeGrid } from '../../src/renderer/labiia/attributes/attribute-grid-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const code = (guid: string, name: string, children: Code[] = []): Code =>
  ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const sel = (guid: string, start: number, end: number, ...codeGuids: string[]): PlainTextSelection =>
  ({ guid, startPosition: start, endPosition: end, codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c })) }) as PlainTextSelection
const doc = (guid: string, name: string, selections: PlainTextSelection[] = []): TextSource =>
  ({ guid, name, sourceType: 'text', selections }) as unknown as TextSource

const info = (role: 'participant' | 'moderator' = 'participant', whole: string[] = []) => ({ role, aliases: [], wholeSourceGuids: whole })

/** Ana: passages in the group and one whole interview; Bia: moderator;
 *  Caio: only a whole interview; two cases called Duda. */
function open(): void {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes([
    code('SAUDE', 'Saúde'),
    code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana'), code('BIA', 'Bia'), code('CAIO', 'Caio'), code('DUDA', 'Duda'), code('DUDA2', 'duda ')])
  ])
  useDocumentStore.setState({
    sources: [
      doc('GRUPO', 'Grupo', [sel('a1', 0, 4, 'ANA', 'SAUDE'), sel('a2', 5, 9, 'ANA'), sel('b1', 10, 14, 'BIA'), sel('d1', 15, 19, 'DUDA2')]),
      doc('ANAS', 'Entrevista Ana'),
      doc('CAIOS', 'Entrevista Caio')
    ],
    sourceContents: { GRUPO: 'aaaa bbbb cccc dddd eeee', ANAS: 'sozinha', CAIOS: 'sozinho' },
    folders: [], sourceFolder: {}, viewedDocumentGuid: null
  })
  useTagStore.setState({
    categories: [{ guid: 'SEXO', name: 'Sexo', type: 'text' }, { guid: 'IDADE', name: 'Idade', type: 'numeric' }],
    tags: [
      { guid: 'F', name: 'Sexo:F', value: 'F', categoryGuid: 'SEXO', memberSourceGuids: [], memberCodeGuids: ['ANA'] },
      { guid: 'M', name: 'Sexo:M', value: 'M', categoryGuid: 'SEXO', memberSourceGuids: [], memberCodeGuids: ['CAIO'] },
      { guid: '30', name: 'Idade:30', value: '30', categoryGuid: 'IDADE', memberSourceGuids: [], memberCodeGuids: ['ANA'] }
    ]
  })
  loadLabiiaState({
    cases: { ANA: info('participant', ['ANAS']), BIA: info('moderator'), CAIO: info('participant', ['CAIOS', 'GONE']), DUDA: info(), DUDA2: info() }
  })
  useQueryStore.getState().clearAll()
  usePendingSelectionStore.getState().setSelection(null)
  startUndoAfresh()
}

const sources = () => useDocumentStore.getState().sources
const events = () => useLabiiaState.getState().events

beforeEach(open)

describe('what the panel counts', () => {
  it('counts passages, and as documents those with a passage and those wholly theirs', () => {
    const index = caseIndex(sources(), projectCases())
    const of = (g: string) => [index.get(g)!.passages, [...index.get(g)!.documents].sort()]
    expect(of('ANA')).toEqual([2, ['ANAS', 'GRUPO']])
    expect(of('BIA')).toEqual([1, ['GRUPO']])
    // A document that is no longer there is not counted.
    expect(of('CAIO')).toEqual([0, ['CAIOS']])
    expect(lostWith(['ANA', 'BIA'], index)).toEqual({ passages: 3, documents: 2 })
  })

  it('writes the characteristics of each case, and sorts, filters and finds it by any of its names', () => {
    const cases = projectCases()
    const tags = useTagStore.getState()
    const labels = { yes: 'Sim', no: 'Não', missing: '-', notApplicable: '-' }
    const traits = createTraits()(cases.map((c) => c.codeGuid), tags.tags, tags.categories, {}, labels)
    expect(traits('ANA')).toEqual({ summary: 'F · 30', detail: 'Sexo: F\nIdade: 30' })
    expect(traits('BIA').summary).toBe('')

    const index = caseIndex(sources(), cases)
    const listed = (opts: Partial<Parameters<typeof listedCases>[2]>) =>
      listedCases(cases, index, { search: '', role: 'all', sort: 'name', locale: 'pt-BR', ...opts }).map((c) => c.codeGuid)
    expect(listed({ sort: 'passages' }).slice(0, 3)).toEqual(['ANA', 'BIA', 'DUDA2'])
    expect(listed({ sort: 'documents' })[0]).toBe('ANA')
    expect(listed({ role: 'moderator' })).toEqual(['BIA'])
    setCaseAliases('BIA', ['Beatríz', 'bia', ' '])
    expect(projectCases()[1].aliases).toEqual(['Beatríz'])
    expect(listedCases(projectCases(), index, { search: 'beatriz', role: 'all', sort: 'name', locale: 'pt-BR' }).map((c) => c.codeGuid)).toEqual(['BIA'])
    expect([...homonyms(cases).keys()].sort()).toEqual(['DUDA', 'DUDA2'])
  })
})

describe('changing cases', () => {
  it('merges into the chosen name, moving passages, documents and characteristics, in one Undo', () => {
    mergeCases(['ANA', 'CAIO'], 'CAIO')
    const caio = projectCases().find((c) => c.codeGuid === 'CAIO')!
    expect(caio.aliases).toEqual(['Ana'])
    expect(caio.wholeSourceGuids).toEqual(expect.arrayContaining(['ANAS', 'CAIOS']))
    expect(caseIndex(sources(), projectCases()).get('CAIO')!.passages).toBe(2)
    // Sex takes many values here, so both stay.
    expect(useTagStore.getState().tags.find((t) => t.guid === 'F')!.memberCodeGuids).toEqual(['CAIO'])
    expect(events()).toHaveLength(1)
    useUndoStore.getState().undo()
    expect(projectCases()).toHaveLength(5)
    expect(sources()[0].selections[0].codings.map((c) => c.codeGuid)).toEqual(['ANA', 'SAUDE'])
  })

  it('deletes cases and their marks, leaving the text and the researcher\'s codes, in one Undo', () => {
    deleteCases(['ANA', 'BIA'])
    expect(projectCases().map((c) => c.codeGuid)).toEqual(['CAIO', 'DUDA', 'DUDA2'])
    expect(sources()[0].selections.map((s) => [s.guid, s.codings.map((c) => c.codeGuid)])).toEqual([['a1', ['SAUDE']], ['d1', ['DUDA2']]])
    expect(useDocumentStore.getState().sourceContents.ANAS).toBe('sozinha')
    expect(useLabiiaState.getState().data.cases.ANA).toBeUndefined()
    useUndoStore.getState().undo()
    expect(projectCases()).toHaveLength(5)
    expect(sources()[0].selections).toHaveLength(4)
  })

  it('gives a role to several at once, as one operation', () => {
    setCaseRole(['ANA', 'CAIO', 'BIA'], 'moderator')
    expect(projectCases().filter((c) => c.role === 'moderator').map((c) => c.codeGuid)).toEqual(['ANA', 'BIA', 'CAIO'])
    expect(events()).toEqual([expect.objectContaining({ action: 'role', counts: { cases: 2 } })])
    useUndoStore.getState().undo()
    expect(projectCases().filter((c) => c.role === 'moderator').map((c) => c.codeGuid)).toEqual(['BIA'])
  })

  it('marks a selected passage as someone\'s speech, out of the codes\' history and recent codes', () => {
    installCodeHistory()
    useHistoryState.setState({ history: emptyHistory() })
    useRecentCodesStore.setState({ recent: [] } as never)
    const recent = JSON.stringify(useRecentCodesStore.getState())
    const before = JSON.stringify(useHistoryState.getState().history)

    // The passage was Ana's: the new speaker takes it, the research code stays.
    expect(markSpeech('BIA', 'GRUPO', [{ start: 0, end: 4 }])).toBe(1)
    expect(sources()[0].selections[0].codings.map((c) => c.codeGuid)).toEqual(['SAUDE', 'BIA'])
    expect(markSpeech('BIA', 'GRUPO', [{ start: 0, end: 4 }])).toBe(0)
    expect(events()).toEqual([expect.objectContaining({ scope: 'case', action: 'speech', counts: { passages: 1, documents: 1 } })])
    expect(JSON.stringify(useRecentCodesStore.getState())).toBe(recent)
    expect(JSON.stringify(useHistoryState.getState().history)).toBe(before)
    expect(analyticCodes(useCodeStore.getState().codes).map((c) => c.guid)).toEqual(['SAUDE'])
    // Only cases can be said to speak.
    expect(markSpeech('SAUDE', 'GRUPO', [{ start: 20, end: 24 }])).toBe(0)
    useUndoStore.getState().undo()
    expect(sources()[0].selections[0].codings.map((c) => c.codeGuid)).toEqual(['ANA', 'SAUDE'])
  })

  it('refuses changes to a project opened only for reading', () => {
    useProjectStore.setState({ newerFormat: '9.0' } as never)
    expect(markSpeech('BIA', 'GRUPO', [{ start: 20, end: 24 }])).toBe(0)
    deleteCases(['ANA'])
    setCaseAliases('ANA', ['x'])
    expect(projectCases()).toHaveLength(5)
    expect(events()).toEqual([])
    useProjectStore.setState({ newerFormat: undefined } as never)
  })
})

describe('when the panel is on screen', () => {
  const shown = (hasCases: boolean) => casesPanelShown(useCasesPanel.getState(), hasCases)

  it('appears with the first case, and stays closed once closed', () => {
    useCasesPanel.setState({ closed: false, opened: false })
    expect([shown(false), shown(true)]).toEqual([false, true])
    closeCasesPanel()
    expect([shown(false), shown(true)]).toEqual([false, false])
    expect(localStorage.getItem('labiia.casesPanelClosed')).toBe('1')
    useCodeStore.getState().setCodes([])
    toggleCasesPanel()
    expect(shown(false)).toBe(true)
    toggleCasesPanel()
    expect(shown(false)).toBe(false)
  })
})

// ── The panel itself ──────────────────────────────────────────────────

let root: Root | null = null
let host: HTMLElement

function draw(): void {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  act(() => root!.render(createElement(CasesPanel, {})))
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  document.body.innerHTML = ''
})

const list = () => host.querySelector<HTMLElement>('[role="listbox"]')!
const row = (guid: string) => document.getElementById(`labiia-case-${guid}`)!
const selectedRows = () => [...host.querySelectorAll('[role="option"][aria-selected="true"]')].map((r) => r.id.replace('labiia-case-', ''))
const click = (el: Element, init: MouseEventInit = {}) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init })) })
const key = (k: string, init: KeyboardEventInit = {}) => act(() => { list().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init })) })
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)!
const menuItem = (name: string) => [...document.querySelectorAll('.context-menu-item')].find((i) => i.textContent === name)!
const dialog = () => document.querySelector('[role="dialog"]')

function data(store: Record<string, string> = {}) {
  return {
    types: [] as string[],
    setData(type: string, value: string) { store[type] = value; this.types.push(type) },
    getData: (type: string) => store[type] ?? '',
    effectAllowed: 'none',
    dropEffect: 'none'
  }
}
const drag = (el: Element, type: string, transfer: ReturnType<typeof data>) => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'dataTransfer', { value: transfer })
  act(() => { el.dispatchEvent(e) })
  return e
}

describe('the panel', () => {
  it('explains what a case is when there are none', () => {
    useCodeStore.getState().setCodes([])
    loadLabiiaState(undefined)
    draw()
    expect(host.textContent).toContain('A case is a person or a group')
    expect(button('Recognise speakers in this document').disabled).toBe(true)
    click(button('New case'))
    expect(dialog()).toBeTruthy()
  })

  it('lists name, role, characteristics, passages and documents, and flags repeated names', () => {
    draw()
    expect(row('ANA').textContent).toBe('AnaParticipant · F · 3022')
    expect(row('BIA').textContent).toContain('Moderator')
    expect(row('ANA').title).toContain('Sexo: F')
    expect(row('DUDA').textContent).toContain('Same name')
    expect(row('ANA').textContent).not.toContain('Same name')
  })

  it('selects with click, Ctrl, Shift and the keyboard as the Codes panel does', () => {
    draw()
    click(row('ANA'))
    click(row('CAIO'), { ctrlKey: true })
    expect(selectedRows()).toEqual(['ANA', 'CAIO'])
    click(row('ANA'))
    click(row('CAIO'), { shiftKey: true })
    expect(selectedRows()).toEqual(['ANA', 'BIA', 'CAIO'])
    click(row('ANA'))
    key('ArrowDown')
    expect(selectedRows()).toEqual(['ANA'])
    expect(list().getAttribute('aria-activedescendant')).toBe('labiia-case-BIA')
    key(' ', { ctrlKey: true })
    expect(selectedRows()).toEqual(['ANA', 'BIA'])
    key('ArrowDown', { shiftKey: true })
    expect(selectedRows()).toEqual(['ANA', 'BIA', 'CAIO'])
    key('a', { ctrlKey: true })
    expect(selectedRows()).toHaveLength(5)
  })

  it('renames in place with F2, and keeps the name on Escape', () => {
    draw()
    click(row('BIA'))
    key('F2')
    const field = () => row('BIA').querySelector('input')!
    const type = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value)
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
    type('Beatriz')
    act(() => { field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(projectCases()[1].name).toBe('Bia')
    key('F2')
    type('Beatriz')
    act(() => { field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(projectCases()[1].name).toBe('Beatriz')
  })

  it('shows marked passages in the query results, with whole documents listed apart', () => {
    draw()
    click(row('BIA'))
    key('Enter')
    expect(dialog()).toBeNull()
    expect(useQueryStore.getState().currentQuery?.codeCondition).toEqual({ type: 'code', codeGuid: 'BIA' })

    // Ana's whole interview has no passage for the query to find.
    useQueryStore.getState().clearAll()
    click(row('ANA'))
    key('Enter')
    expect(dialog()!.textContent).toContain('Entrevista Ana')
    expect(useQueryStore.getState().currentQuery).toBeNull()
    click(button('View the 2 marked passages'))
    expect(useQueryStore.getState().currentQuery?.codeCondition).toEqual({ type: 'code', codeGuid: 'ANA' })
    const found = executeQuery(useQueryStore.getState().currentQuery!, sources(), useDocumentStore.getState().sourceContents, flattenCodes(useCodeStore.getState().codes), [])
    expect(found.map((r) => r.selectionGuid)).toEqual(['a1', 'a2'])

    // Only a whole document: it can be opened from there.
    click(row('CAIO'))
    key('Enter')
    click(button('Open Entrevista Caio'))
    expect(useDocumentStore.getState().viewedDocumentGuid).toBe('CAIOS')
    expect(dialog()).toBeNull()
  })

  it('confirms a deletion saying what loses its case', () => {
    draw()
    click(row('ANA'))
    key('Delete')
    expect(dialog()!.textContent).toContain('2 passages in 2 documents will no longer have a case.')
    expect(projectCases()).toHaveLength(5)
    click(button('Delete'))
    expect(projectCases()).toHaveLength(4)
  })

  it('merges a case dropped on another, after asking which name stays', () => {
    draw()
    const transfer = data()
    drag(row('CAIO'), 'dragstart', transfer)
    expect(JSON.parse(transfer.getData(CASES_DRAG_TYPE))).toEqual([{ guid: 'CAIO', name: 'Caio' }])
    expect(transfer.types).toEqual([CASES_DRAG_TYPE])
    drag(row('ANA'), 'drop', transfer)
    expect(dialog()!.textContent).toContain('Which name stays?')
    expect(projectCases()).toHaveLength(5)
    click(dialog()!.querySelector('.modal-actions button:last-child')!)
    expect(projectCases().map((c) => c.codeGuid)).not.toContain('CAIO')
    expect(projectCases()[0].aliases).toEqual(['Caio'])
  })

  it('marks the selected text from the button and by dropping a case on it', () => {
    draw()
    const text = document.body.appendChild(document.createElement('div'))
    text.className = 'text-document'
    const select = (startCp: number, endCp: number) => act(() => {
      usePendingSelectionStore.getState().setSelection({ kind: 'text', sourceGuid: 'GRUPO', startCp, endCp, selectedText: 'eeee' })
    })
    click(row('BIA'))
    expect(button('Mark speech').disabled).toBe(true)
    select(20, 24)
    click(button('Mark speech'))
    expect(sources()[0].selections.at(-1)!.codings.map((c) => c.codeGuid)).toEqual(['BIA'])
    expect(host.textContent).toContain('1 passage marked as Bia’s speech.')

    select(5, 9)
    const transfer = data()
    drag(row('CAIO'), 'dragstart', transfer)
    expect(drag(text, 'dragover', transfer).defaultPrevented).toBe(true)
    drag(text, 'drop', transfer)
    expect(sources()[0].selections.find((s) => s.guid === 'a2')!.codings.map((c) => c.codeGuid)).toEqual(['CAIO'])
  })

  it('offers roles, whole documents and characteristics from the menu', () => {
    draw()
    click(row('ANA'))
    click(row('CAIO'), { ctrlKey: true })
    act(() => { row('CAIO').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    expect(menuItem('Rename')).toBeUndefined()
    click(menuItem('Mark as moderator'))
    expect(projectCases().filter((c) => c.role === 'moderator')).toHaveLength(3)

    act(() => { row('BIA').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    expect(selectedRows()).toEqual(['BIA'])
    click(menuItem('Whole documents of this case…'))
    const box = (name: string) => [...dialog()!.querySelectorAll('label')].find((l) => l.textContent!.startsWith(name))!
    expect(box('Entrevista Ana').textContent).toContain('now Ana’s')
    click(box('Entrevista Ana').querySelector('input')!)
    click(button('Save'))
    const whole = Object.fromEntries(projectCases().map((c) => [c.codeGuid, c.wholeSourceGuids]))
    expect(whole.BIA).toEqual(['ANAS'])
    expect(whole.ANA).toEqual([])

    act(() => { row('BIA').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    click(menuItem('Characteristics'))
    expect(useAttributeGrid.getState()).toEqual({ open: true, caseGuid: 'BIA' })
  })

  it('only shows a project opened for reading', () => {
    useProjectStore.setState({ newerFormat: '9.0' } as never)
    draw()
    click(row('ANA'))
    expect(button('New case').disabled).toBe(true)
    act(() => { row('ANA').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    expect(menuItem('Delete').getAttribute('aria-disabled')).toBe('true')
    click(menuItem('Delete'))
    expect(dialog()).toBeNull()
    useProjectStore.setState({ newerFormat: undefined } as never)
  })
})

describe('at size', () => {
  it('opens a thousand cases with twenty thousand passages at once', () => {
    const cases = Array.from({ length: 1000 }, (_, i) => code(`C${i}`, `Pessoa ${i}`))
    useCodeStore.getState().setCodes([code(SYSTEM_ROOT_GUID.cases, 'Casos', cases)])
    useDocumentStore.setState({
      sources: Array.from({ length: 200 }, (_, d) =>
        doc(`D${d}`, `Doc ${d}`, Array.from({ length: 100 }, (_, i) => sel(`s${d}-${i}`, i * 5, i * 5 + 4, `C${(d * 100 + i) % 1000}`))))
    })
    loadLabiiaState(undefined)
    const time = (label: string, fn: () => void, limit: number) => {
      const from = performance.now()
      fn()
      const ms = performance.now() - from
      process.stdout.write(`[cases-panel] ${label}: ${ms.toFixed(0)} ms\n`)
      expect(ms).toBeLessThan(limit)
    }
    const listed = projectCases()
    // The limits are generous: they are there to catch work that grows with the
    // square of the size, in a simulated page on a slow computer.
    time('index and sort', () => {
      const index = caseIndex(sources(), listed)
      expect(index.get('C7')!.passages).toBe(20)
      listedCases(listed, index, { search: '', role: 'all', sort: 'passages', locale: 'pt-BR' })
    }, 2000)
    time('first draw', draw, 10000)
    act(() => root!.unmount())
    time('draw again', draw, 8000)
    // Only the rows near the screen are drawn.
    expect(host.querySelectorAll('[role="option"]').length).toBeLessThan(80)
    time('select all', () => { click(row('C0')); key('a', { ctrlKey: true }) }, 8000)
    time('role of all', () => act(() => setCaseRole(listed.map((c) => c.codeGuid), 'moderator')), 8000)
    time('merge 2', () => act(() => mergeCases(['C0', 'C1'], 'C0')), 8000)
    time('merge 20', () => act(() => mergeCases(listed.slice(2, 22).map((c) => c.codeGuid), 'C0')), 20000)
    time('delete 100', () => act(() => deleteCases(listed.slice(100, 200).map((c) => c.codeGuid))), 40000)
  }, 120000)
})
