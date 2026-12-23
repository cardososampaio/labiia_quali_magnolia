import { beforeEach, describe, expect, it } from 'vitest'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useUndoStore } from '../../src/renderer/stores/undo-store'
import { lastCodingOf, undoLastCoding } from '../../src/renderer/labiia/undo-last-coding'
import type { TextSource } from '../../src/renderer/models/types'

// "Undo the last coding" on a code takes back what was last coded with that
// code, as Undo would, whatever was done with other codes since.

const at = (s: number, ms = 0) => new Date(Date.UTC(2030, 0, 1, 12, 0, s, ms)).toISOString()
const passage = (guid: string, marked: string | undefined, codings: [string, string, string?][]) =>
  ({ guid, startPosition: 0, endPosition: 5, creationDateTime: marked, codings: codings.map(([g, codeGuid, creationDateTime]) => ({ guid: g, codeGuid, creationDateTime })) })
const doc = (guid: string, ...selections: unknown[]) => ({ guid, name: guid, selections }) as unknown as TextSource
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const passages = () => useDocumentStore.getState().sources.flatMap((s) => s.selections.map((sel) => `${sel.guid}:${sel.codings.map((c) => c.guid)}`))

beforeEach(async () => {
  useDocumentStore.setState({
    sources: [
      doc('D1', passage('s1', at(1), [['a1', 'A', at(1)], ['b1', 'B', at(9)]]), passage('s2', at(2), [['a2', 'A', at(5)]])),
      doc('D2', passage('s3', at(7), [['a3', 'A', at(7, 20)]]))
    ]
  })
  await wait(600)
  useUndoStore.getState().clearHistory()
})

describe('undo the last coding of a code', () => {
  it('takes back that code’s last coding, then the one before', () => {
    expect(undoLastCoding('A')).toBe(1)
    // The passage was marked to be coded, so it goes with the coding.
    expect(passages()).toEqual(['s1:a1,b1', 's2:a2'])
    expect(undoLastCoding('A')).toBe(1)
    // This one was marked long before: it stays.
    expect(passages()).toEqual(['s1:a1,b1', 's2:'])
    expect(undoLastCoding('A')).toBe(1)
    expect(passages()).toEqual(['s1:b1', 's2:'])
    expect(undoLastCoding('A')).toBe(0)
  })

  it('is an edit that Undo reverses', async () => {
    const before = passages()
    undoLastCoding('A')
    useUndoStore.getState().undo()
    expect(passages()).toEqual(before)
    useUndoStore.getState().redo()
    expect(passages()).toEqual(['s1:a1,b1', 's2:a2'])
  })

  it('takes back together what was coded together', () => {
    const many = Array.from({ length: 5 }, (_, i) => passage(`p${i}`, at(20, i * 300), [[`c${i}`, 'A', at(20, i * 300)]]))
    useDocumentStore.setState({ sources: [doc('D', passage('old', at(1), [['x', 'A', at(19)]]), ...many)] })
    expect(undoLastCoding('A')).toBe(5)
    expect(passages()).toEqual(['old:x'])
  })

  it('never takes an undated coding for the last', () => {
    const sources = [doc('D', passage('s', undefined, [['x', 'A']]))]
    expect(lastCodingOf(sources, 'A')).toBeNull()
    expect(lastCodingOf(sources, 'none')).toBeNull()
  })
})
