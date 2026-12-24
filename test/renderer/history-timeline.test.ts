// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}), emit: vi.fn(), emitTo: vi.fn() }))

import { i18n, t } from '../../src/renderer/i18n'
import { codeRelations, type CodeHistory, type HistoryEntry } from '../../src/renderer/labiia/code-history-model'
import { useHistoryState, projectKey } from '../../src/renderer/labiia/code-history-model'
import { openCodeHistory, closeCodeHistory } from '../../src/renderer/labiia/code-history-store'
import { CodeHistoryDialog } from '../../src/renderer/labiia/CodeHistoryDialog'
import { buildTimeline, filterTimeline, groupByDay, timelineColumns, dayKey, NO_FILTERS } from '../../src/renderer/labiia/history/timeline'
import { tableData, tableCsv } from '../../src/renderer/labiia/tables/export'
import { useLabiiaState, loadLabiiaState } from '../../src/renderer/labiia/state/store'
import type { ProjectEvent } from '../../src/renderer/labiia/state/model'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeAll(async () => { await i18n.changeLanguage('pt-BR') })

const entry = (id: string, at: string, more: Partial<HistoryEntry> = {}): HistoryEntry =>
  ({ id, at, user: 'Bia', action: 'created', origin: 'edit', codeGuid: 'C1', codeName: 'Escola', path: 'Escola', after: 'Escola', ...more })
const event = (id: string, at: string, more: Partial<ProjectEvent> = {}): ProjectEvent =>
  ({ id, at, user: 'Ana', scope: 'case', action: 'create', origin: 'edit', target: { guid: 'K1', name: 'Entrevistada 1' }, ...more })
const history = (...entries: HistoryEntry[]): CodeHistory => ({ version: 1, enabled: true, entries })
const build = (h: CodeHistory, events: ProjectEvent[]) => buildTimeline(h, events, t, i18n.language)

describe('one timeline out of the two histories', () => {
  const h = history(entry('a', '2030-03-01T12:00:00Z'), entry('c', '2030-03-03T12:00:00Z', { action: 'renamed', before: 'Aula', after: 'Escola', justification: 'termo mais amplo' }))
  const events = [
    event('b', '2030-03-02T12:00:00Z', { counts: { cases: 1 } }),
    event('d', '2030-03-03T13:00:00Z', { origin: 'undo' })
  ]

  it('puts them in the order they happened', () => {
    expect(build(h, events).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('says an undone operation as undone', () => {
    const undone = build(h, events).find((i) => i.id === 'd')!
    expect(undone.undone).toBe(true)
    expect(undone.what).toContain('Desfeito')
  })

  it('filters by what it concerns, person, days and text', () => {
    const items = build(h, events)
    const ids = (f: Partial<typeof NO_FILTERS>) => filterTimeline(items, { ...NO_FILTERS, ...f }).map((i) => i.id)
    expect(ids({ scope: 'code' })).toEqual(['a', 'c'])
    expect(ids({ scope: 'case' })).toEqual(['b', 'd'])
    expect(ids({ user: 'Ana' })).toEqual(['b', 'd'])
    expect(ids({ from: dayKey('2030-03-02T12:00:00Z'), to: dayKey('2030-03-02T12:00:00Z') })).toEqual(['b'])
    expect(ids({ query: 'AMPLO' })).toEqual(['c'])
    expect(ids({ query: 'entrevistada' })).toEqual(['b', 'd'])
    expect(ids({ action: 'renamed' })).toEqual(['c'])
  })

  it('heads each day once, whatever the order', () => {
    const rows = groupByDay(build(h, events).reverse())
    expect(rows.filter((r) => r.type === 'day')).toHaveLength(3)
    expect(rows[0].type).toBe('day')
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length)
  })

  it('shows, for one code, its changes and the operations made on it', () => {
    const relationOf = codeRelations(h, 'C1', [])
    const items = buildTimeline(h, [event('x', '2030-03-04T00:00:00Z', { scope: 'coding-batch', action: 'code-results', target: { guid: 'C1' } }), ...events], t, i18n.language,
      { relationOf, codeGuids: new Set(['C1']) })
    expect(items.map((i) => i.id)).toEqual(['a', 'c', 'x'])
  })

  it('exports the date to be sorted and to be read, and no formula', () => {
    const items = build(history(entry('a', '2030-03-01T12:00:00Z', { codeName: '=1+1', justification: 'porque sim' })), [])
    const table = tableData(items, timelineColumns(t), 'Histórico')
    const csv = tableCsv(table, ';')
    expect(csv).toContain('2030-03-01T12:00:00Z;')
    expect(csv).toMatch(/;\d{2}\/03\/2030 \d{2}:\d{2};/)
    expect(csv).toContain("'=1+1")
    expect(csv).toContain('porque sim')
  })
})

describe('the History window', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
    useCodeStore.getState().setCodes([])
    loadLabiiaState(undefined)
    window.api = { askConfirm: vi.fn().mockResolvedValue(true) } as never
  })

  const many = (n: number): ProjectEvent[] =>
    Array.from({ length: n }, (_, i) => event(`e${i}`, new Date(Date.UTC(2030, 0, 1, 0, i * 7)).toISOString(), { counts: { cases: 1 } }))

  async function show(events: ProjectEvent[], h: CodeHistory = history()) {
    useLabiiaState.setState({ events })
    useHistoryState.setState({ owner: projectKey(useProjectStore.getState()), history: h })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      openCodeHistory()
      root.render(createElement(CodeHistoryDialog))
    })
    return { host, unmount: async () => { await act(async () => { closeCodeHistory(); root.unmount() }); host.remove() } }
  }

  const type = async (el: HTMLTextAreaElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
  }

  it('keeps the justification of an operation and of a change to a code', async () => {
    const { host, unmount } = await show([event('b', '2030-03-02T12:00:00Z')], history(entry('a', '2030-03-01T12:00:00Z')))
    const [newest, oldest] = [...host.querySelectorAll('textarea')]
    await type(newest, 'pedido da banca')
    await type(oldest, 'do roteiro')
    expect(useLabiiaState.getState().events[0].justification).toBe('pedido da banca')
    expect(useHistoryState.getState().history.entries[0].justification).toBe('do roteiro')
    await unmount()
  })

  it('draws only what is near the screen out of 10 thousand entries', async () => {
    const events = many(10_000)
    const h = history()
    let start = performance.now()
    build(h, events)
    const worded = performance.now() - start
    start = performance.now()
    build(h, events)
    const again = performance.now() - start
    start = performance.now()
    const { host, unmount } = await show(events)
    const opened = performance.now() - start
    const rows = host.querySelectorAll('[role="row"]').length
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!
    start = performance.now()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'entrevistada')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const searched = performance.now() - start
    start = performance.now()
    await type(host.querySelector('textarea')!, 'x')
    const justified = performance.now() - start
    console.log(`10k: words ${worded.toFixed(0)} ms, rebuild ${again.toFixed(0)} ms, open ${opened.toFixed(0)} ms, search ${searched.toFixed(0)} ms, justify ${justified.toFixed(0)} ms, rows drawn ${rows}`)
    expect(rows).toBeLessThan(60)
    await unmount()
  })
})
