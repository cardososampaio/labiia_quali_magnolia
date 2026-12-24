// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import '../../src/renderer/i18n'
import type { Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useUndoStore, startUndoAfresh } from '../../src/renderer/stores/undo-store'
import { RepeatCodingDialog } from '../../src/renderer/labiia/repeat-coding/RepeatCodingDialog'

// The window of "repeat coding": it searches on its own and codes only what
// the researcher ticks, in one step.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const sel = (guid: string, start: number, end: number): PlainTextSelection =>
  ({ guid, startPosition: start, endPosition: end, codings: [{ guid: `${guid}c`, codeGuid: 'A' }] })
const doc = (guid: string, selections: PlainTextSelection[] = []): TextSource =>
  ({ guid, name: guid, sourceType: 'text', selections }) as TextSource

describe('the window', () => {
  let root: Root
  let host: HTMLDivElement
  const texts = { O: 'falta médico', D: 'falta médico e falta médico' }
  const code = (guid: string, name: string): Code => ({ guid, name, isCodable: true, color: '#888888', children: [] })
  const selections = () => useDocumentStore.getState().sources[1].selections

  afterEach(async () => {
    await act(async () => { root.unmount() })
    host.remove()
  })

  it('searches on its own, codes what is ticked in one step and drops it from the list', async () => {
    useProjectStore.setState({ creatingUserGUID: 'u1', checkoutMarker: null, newerFormat: null } as never)
    useDocumentStore.setState({ sources: [doc('O', [sel('s', 0, 12)]), doc('D')], sourceContents: texts })
    useCodeStore.getState().setCodes([code('A', 'Acesso')])
    startUndoAfresh()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => { root.render(createElement(RepeatCodingDialog, { codeGuid: 'A', onClose: () => {} })) })
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    const rows = () => host.querySelectorAll('.labiia-repeat-check input')
    expect(rows()).toHaveLength(2)
    // Nothing is coded until it is ticked and applied.
    expect(selections()).toEqual([])
    const group = [...host.querySelectorAll<HTMLButtonElement>('.labiia-repeat-group button')]
    await act(async () => { group[0].click() })
    const apply = () => [...host.querySelectorAll<HTMLButtonElement>('.modal-actions button')][1]
    await act(async () => { apply().click() })
    expect(selections().map((s) => [s.startPosition, s.endPosition, s.codings[0].codeGuid])).toEqual([[0, 12, 'A'], [15, 27, 'A']])
    expect(rows()).toHaveLength(0)
    useUndoStore.getState().undo()
    expect(selections()).toEqual([])
  })
})
