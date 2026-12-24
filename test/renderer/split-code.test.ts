// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import '../../src/renderer/i18n'
import type { Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useUndoStore, startUndoAfresh } from '../../src/renderer/stores/undo-store'
import { rememberOpenedHistory, useHistoryState } from '../../src/renderer/labiia/code-history-model'
import { installCodeHistory } from '../../src/renderer/labiia/code-history-store'
import { entryDetails } from '../../src/renderer/labiia/code-history-export'
import { historyToMarkdown } from '../../src/renderer/labiia/code-history-report'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { applySplit, nameProblem, type SplitColumn, type SplitPlan } from '../../src/renderer/labiia/split-code/split'
import { passagesOf } from '../../src/renderer/labiia/split-code/passages'
import { SplitCodeDialog } from '../../src/renderer/labiia/split-code/SplitCodeDialog'

// Dividing a code takes its passages to subcodes of it, keeping each passage,
// who coded it and when, and everything else it is coded with; one Undo takes
// the whole division back.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
installCodeHistory()

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#888888', children })
const coding = (selection: string, codeGuid: string, user = 'ana', when = '2026-01-01T10:00:00Z') =>
  ({ guid: `${selection}-${codeGuid}`, codeGuid, creatingUser: user, creationDateTime: when })
const passage = (guid: string, start: number, codes: string[], more: Partial<PlainTextSelection> = {}): PlainTextSelection =>
  ({ guid, startPosition: start, endPosition: start + 4, codings: codes.map((c) => coding(guid, c)), ...more })

const project = { creatingUserGUID: 'u1', creationDateTime: '2026-01-01T00:00:00Z', filePath: null }
const tree = () => [code('A', 'Saúde', [code('OLD', 'Antigo')]), code('B', 'Escola')]
const text = 'fila '.repeat(200)

function load(selections: PlainTextSelection[]) {
  useProjectStore.setState({ ...project, checkoutMarker: null, newerFormat: null } as never)
  useDocumentStore.setState({ sources: [{ guid: 'D', name: 'Entrevista', sourceType: 'text', selections } as TextSource], sourceContents: { D: text } })
  useCodeStore.getState().setCodes(tree())
  loadLabiiaState(undefined)
  rememberOpenedHistory({ ...project })
  startUndoAfresh()
}

const all = () => useDocumentStore.getState().sources[0].selections
const codesOf = (guid: string) => all().find((s) => s.guid === guid)!.codings.map((c) => c.codeGuid)
const subcodes = () => useCodeStore.getState().findCode('A')!.children
const byName = (name: string) => subcodes().find((c) => c.name === name)!.guid
const column = (id: string, name: string): SplitColumn => ({ id, name, color: '#111111' })
const plan = (marks: [string, string[]][], more: Partial<SplitPlan> = {}): SplitPlan => ({
  codeGuid: 'A',
  columns: [column('n1', 'Acesso'), column('n2', 'Espera'), column('n3', 'Custo')],
  marks: new Map(marks.map(([k, v]) => [k, new Set(v)])),
  rest: { name: 'Geral', color: '#222222' },
  ...more
})

describe('dividing a code', () => {
  beforeEach(() => load([
    passage('s1', 0, ['A', 'B'], { surveyCell: undefined, timeRange: { startTime: 1, endTime: 2 } }),
    passage('s2', 5, ['A']),
    passage('s3', 10, ['A', 'OLD']),
    passage('s4', 15, ['B'])
  ]))

  it('moves each passage to its subcodes, keeping place, author, date and other codes', () => {
    const before = all()
    expect(applySplit(plan([['s1', ['n1']], ['s2', ['n1', 'n2']]]))).toEqual({ moved: 3, created: 4 })
    expect(codesOf('s1')).toEqual([byName('Acesso'), 'B'])
    expect(codesOf('s2')).toEqual([byName('Acesso'), byName('Espera')])
    // What was not ticked goes to the subcode for the rest.
    expect(codesOf('s3')).toEqual([byName('Geral'), 'OLD'])
    expect(codesOf('s4')).toEqual(['B'])
    const [s1, s2] = all()
    expect(s1).toMatchObject({ guid: 's1', startPosition: 0, endPosition: 4, timeRange: before[0].timeRange })
    for (const c of [s1.codings[0], ...s2.codings]) expect(c).toMatchObject({ creatingUser: 'ana', creationDateTime: '2026-01-01T10:00:00Z' })
    expect(new Set(s2.codings.map((c) => c.guid)).size).toBe(2)
    expect(all()[3]).toBe(before[3])
  })

  it('leaves the rest in the code when asked, and makes no subcode for it', () => {
    applySplit(plan([['s2', ['n2']]], { rest: null }))
    expect(codesOf('s1')).toEqual(['A', 'B'])
    expect(codesOf('s2')).toEqual([byName('Espera')])
    expect(subcodes().map((c) => c.name)).toEqual(['Antigo', 'Acesso', 'Espera', 'Custo'])
  })

  it('never gives a passage twice a subcode it has, whether chosen or for the rest', () => {
    const old: SplitColumn = { id: 'OLD', name: 'Antigo', color: '#333333', existing: true }
    // s3 has the subcode already: with its column there, that is where it is.
    applySplit(plan([['s1', ['OLD']]], { columns: [old, column('n1', 'Acesso')], rest: { name: ' antigo ', color: '#000000' } }))
    expect(codesOf('s3')).toEqual(['OLD'])
    expect(codesOf('s1')).toEqual(['OLD', 'B'])
    // A rest subcode with the name of one there is that one.
    expect(codesOf('s2')).toEqual(['OLD'])
    expect(subcodes().map((c) => c.name)).toEqual(['Antigo', 'Acesso'])
  })

  it('refuses names that would be confused, and ignores a column with no name and no tick', () => {
    const a = useCodeStore.getState().findCode('A')!
    expect(nameProblem(a, plan([], { columns: [column('n1', 'antigo')] }))).toBe('repeated')
    expect(nameProblem(a, plan([], { columns: [column('n1', 'X'), column('n2', 'x ')] }))).toBe('repeated')
    expect(nameProblem(a, plan([['s1', ['n1']]], { columns: [column('n1', ' ')] }))).toBe('unnamed')
    expect(nameProblem(a, plan([], { rest: { name: '', color: '#000000' } }))).toBe('rest')
    expect(applySplit(plan([['s1', ['n1']]], { columns: [column('n1', '')] }))).toBeNull()
    expect(all()[0].codings.map((c) => c.codeGuid)).toEqual(['A', 'B'])
    applySplit(plan([], { columns: [column('n1', ''), column('n2', 'Espera')], rest: null }))
    expect(subcodes().map((c) => c.name)).toEqual(['Antigo', 'Espera'])
  })

  it('changes nothing in a project someone else has', () => {
    useProjectStore.setState({ checkoutMarker: { userName: 'outra pessoa' } } as never)
    expect(applySplit(plan([['s1', ['n1']]]))).toBeNull()
    expect(subcodes()).toHaveLength(1)
  })

  it('says in both histories where the new subcodes came from, and why', () => {
    applySplit(plan([['s1', ['n1']], ['s2', ['n1']]], { justification: '  eram duas coisas ' }))
    const created = useHistoryState.getState().history.entries.filter((e) => e.action === 'created')
    expect(created.map((e) => [e.codeName, e.splitFromGuid, e.splitFromName, e.passages])).toEqual([
      ['Acesso', 'A', 'Saúde', 2], ['Espera', 'A', 'Saúde', 0], ['Custo', 'A', 'Saúde', 0], ['Geral', 'A', 'Saúde', 1]
    ])
    expect(created[0].justification).toBe('eram duas coisas')
    expect(entryDetails(created[0])).toMatch(/Saúde.*2/)
    const report = historyToMarkdown(useHistoryState.getState().history, 'P', useCodeStore.getState().codes)
    expect(report).toContain('Saúde')
    // One reason for the whole division, written once.
    expect(report.split('eram duas coisas')).toHaveLength(2)
    expect(useLabiiaState.getState().events).toEqual([
      expect.objectContaining({ scope: 'coding-batch', action: 'split', target: { guid: 'A', name: 'Saúde' }, counts: { passages: 3, codes: 4 } })
    ])
  })
})

it('divides 80 passages into three subcodes and takes it all back with one Undo', () => {
  load(Array.from({ length: 80 }, (_, i) => passage(`p${i}`, i * 5, ['A'])))
  const before = { codes: useCodeStore.getState().codes, sources: useDocumentStore.getState().sources }
  const marks = Array.from({ length: 80 }, (_, i): [string, string[]] => [`p${i}`, [`n${(i % 3) + 1}`]])
  expect(applySplit(plan(marks))).toEqual({ moved: 80, created: 3 })
  expect(passagesOf('A', useDocumentStore.getState().sources, { D: text })).toEqual([])
  expect(all().filter((s) => s.codings[0].codeGuid === byName('Acesso'))).toHaveLength(27)
  useUndoStore.getState().undo()
  expect(useCodeStore.getState().codes).toBe(before.codes)
  expect(useDocumentStore.getState().sources).toBe(before.sources)
  expect(useUndoStore.getState().canUndo()).toBe(false)
  useUndoStore.getState().redo()
  expect(subcodes()).toHaveLength(4)
  expect(passagesOf('A', useDocumentStore.getState().sources, { D: text })).toEqual([])
})

it('measures dividing 5 thousand passages', () => {
  load(Array.from({ length: 5000 }, (_, i) => passage(`p${i}`, (i % 190) * 5, ['A'])))
  const marks = Array.from({ length: 5000 }, (_, i): [string, string[]] => [`p${i}`, [`n${(i % 3) + 1}`]])
  let t = performance.now()
  const rows = passagesOf('A', useDocumentStore.getState().sources, { D: text })
  const listed = performance.now() - t
  t = performance.now()
  expect(applySplit(plan(marks))!.moved).toBe(5000)
  console.log(`split: list ${rows.length} passages ${listed.toFixed(0)} ms; apply ${(performance.now() - t).toFixed(0)} ms`)
})

describe('the window', () => {
  let root: Root
  let host: HTMLDivElement
  const closed = vi.fn()
  const grid = () => host.querySelector<HTMLElement>('[role="grid"]')!
  const press = async (key: string) => {
    await act(async () => { grid().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })
  }
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const names = () => [...host.querySelectorAll<HTMLInputElement>('.labiia-split-column input[type="text"]')]
  const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.modal-actions button')]

  afterEach(async () => {
    await act(async () => { root.unmount() })
    host.remove()
    closed.mockReset()
  })

  const open = async (count: number) => {
    load(Array.from({ length: count }, (_, i) => passage(`p${i}`, i * 5, ['A'])))
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => { root.render(createElement(SplitCodeDialog, { codeGuid: 'A', onClose: closed })) })
  }

  it('ticks with the number keys and goes on to the next passage, then divides', async () => {
    await open(3)
    await type(names()[0], 'Acesso')
    await type(names()[1], 'Espera')
    await press('1')
    await press('2')
    expect(host.querySelector('[role="status"]')!.textContent).toContain('2')
    await act(async () => { buttons()[1].click() })
    expect(closed).toHaveBeenCalled()
    expect(codesOf('p0')).toEqual([byName('Acesso')])
    expect(codesOf('p1')).toEqual([byName('Espera')])
    expect(codesOf('p2')).toEqual([byName('General')])
  })

  it('draws only the rows in view', async () => {
    await open(2000)
    expect(host.querySelectorAll('.labiia-tool-row').length).toBeLessThan(60)
  })

  it('asks before throwing work away', async () => {
    const ask = vi.fn().mockResolvedValue(false)
    ;(window as unknown as { api: unknown }).api = { askConfirm: ask }
    await open(2)
    await press('1')
    await act(async () => { buttons()[0].click() })
    expect(ask).toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
    ask.mockResolvedValue(true)
    await act(async () => { buttons()[0].click() })
    expect(closed).toHaveBeenCalled()
  })
})
