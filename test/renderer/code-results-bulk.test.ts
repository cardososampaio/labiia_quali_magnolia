import { describe, it, expect, beforeEach, vi } from 'vitest'
import { codeAllResults } from '../../src/renderer/app/code-results'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useQueryStore } from '../../src/renderer/stores/query-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useUndoStore, startUndoAfresh } from '../../src/renderer/stores/undo-store'
import { useRecentCodesStore } from '../../src/renderer/stores/recent-codes-store'
import { useLabiiaState, loadLabiiaState } from '../../src/renderer/labiia/state/store'
import type { QueryResult, TextSource } from '../../src/renderer/models/types'

// Coding thousands of results is one operation: one change, one Undo, one
// entry in the history and one recent code.

const DOCS = 20
const PER_DOC = 250

const results: QueryResult[] = []
for (let d = 0; d < DOCS; d++) {
  for (let i = 0; i < PER_DOC; i++) {
    results.push({ sourceGuid: `d${d}`, selectionGuid: `text-match-d${d}-${i * 10}`, startPosition: i * 10, endPosition: i * 10 + 6, matchedText: 'escola', matchedCodes: [] } as unknown as QueryResult)
  }
}
const sources = () => useDocumentStore.getState().sources
const passages = () => sources().reduce((n, s) => n + s.selections.length, 0)

beforeEach(() => {
  useDocumentStore.setState({
    sources: Array.from({ length: DOCS }, (_, d) => ({ guid: `d${d}`, name: `D${d}`, sourceType: 'text', selections: [] }) as unknown as TextSource),
    sourceContents: {}
  })
  useCodeStore.setState({ codes: [] })
  useProjectStore.setState({ checkoutMarker: null, newerFormat: null, isDirty: false })
  useRecentCodesStore.getState().clear()
  loadLabiiaState(undefined)
  useQueryStore.setState({ results, isActive: false })
  startUndoAfresh()
})

describe('codeAllResults with thousands of results', () => {
  it('codes them in under a second, as one step', async () => {
    let changes = 0
    const stop = useDocumentStore.subscribe(() => changes++)
    const start = performance.now()
    await codeAllResults('code')
    const took = performance.now() - start
    stop()
    expect(took).toBeLessThan(1000)
    expect(passages()).toBe(DOCS * PER_DOC)
    expect(changes).toBe(1)
    expect(useProjectStore.getState().isDirty).toBe(true)
    expect(useRecentCodesStore.getState().codeGuids).toEqual(['code'])
    expect(useLabiiaState.getState().events.map((e) => [e.action, e.counts])).toEqual([['code-results', { passages: DOCS * PER_DOC }]])

    useUndoStore.getState().undo()
    expect(passages()).toBe(0)
    useUndoStore.getState().redo()
    expect(passages()).toBe(DOCS * PER_DOC)
  })

  it('does not duplicate passages when run again', async () => {
    await codeAllResults('code')
    await codeAllResults('code')
    expect(passages()).toBe(DOCS * PER_DOC)
    expect(useLabiiaState.getState().events).toHaveLength(1)
    await codeAllResults('other')
    expect(passages()).toBe(DOCS * PER_DOC)
    expect(sources()[0].selections[0].codings.map((c) => c.codeGuid)).toEqual(['code', 'other'])
  })

  it('turns sentences and other results without a passage into passages', async () => {
    useQueryStore.setState({ results: [{ ...results[0], selectionGuid: 'sentence-d0-0:6' }] })
    await codeAllResults('code')
    expect(passages()).toBe(1)
  })

  it('changes nothing in a project that is in use by someone else', async () => {
    const prompt = vi.fn()
    useProjectStore.setState({ checkoutMarker: { userName: 'other' } as never, promptCheckoutConflict: prompt })
    await codeAllResults('code')
    expect(passages()).toBe(0)
    expect(prompt).toHaveBeenCalled()
  })
})
