// @vitest-environment jsdom
import { act, createElement, Fragment } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QuickCoding } from '../../src/renderer/components/QuickCoding/QuickCoding'
import { TextDocumentPane } from '../../src/renderer/components/DocumentViewer/TextDocumentPane'
import { selectionForNewCode } from '../../src/renderer/labiia/current-text-selection'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { usePendingSelectionStore } from '../../src/renderer/stores/pending-selection-store'
import type { TextSource } from '../../src/renderer/models/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const source = { guid: 'doc', name: 'Example', selections: [] } as unknown as TextSource
let host: HTMLElement
let root: Root
const bar = (): HTMLElement | null => document.querySelector('.qc-bar')
const press = (label: string): void => {
  const b = [...bar()!.querySelectorAll('button')].find((x) => x.textContent === label)!
  act(() => b.click())
}
const coded = () => useDocumentStore.getState().sources[0].selections
  .map((s) => [s.startPosition, s.endPosition, s.codings.map((c) => useCodeStore.getState().findCode(c.codeGuid)?.name)])

/** Selects "First" (0–5) or "second" (6–12) in the document. */
function select(from: number, to: number): void {
  const view = host.querySelector('.text-document')!
  const node = view.querySelector('[data-cpoffset="0"]')!.firstChild!
  act(() => {
    window.getSelection()!.setBaseAndExtent(node, from, node, to)
    view.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
}

/** Moves to the search as a browser does: the highlight leaves the document. */
function goToSearch(): void {
  act(() => {
    bar()!.querySelector('input')!.focus()
    window.getSelection()!.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
  })
}

beforeEach(async () => {
  const createRange = document.createRange.bind(document)
  vi.spyOn(document, 'createRange').mockImplementation(() =>
    Object.assign(createRange(), { getClientRects: () => [new DOMRect(10, 10, 10, 15)] }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  useCodeStore.setState({ codes: [] })
  useDocumentStore.setState({ sources: [{ ...source, selections: [] }] })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root.render(createElement(Fragment, null,
    createElement(TextDocumentPane, {
      source, content: 'First second First', sourceType: undefined, pane: 'primary', active: true, onActivate: vi.fn()
    }),
    createElement(QuickCoding))))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('is in the program window, so selecting a passage can show it', async () => {
  const app = await import('node:fs').then((fs) => fs.readFileSync('src/renderer/App.tsx', 'utf8'))
  expect(app).toContain('<QuickCoding />')
})

it('appears with the selection and codes it in vivo, once', () => {
  expect(bar()).toBeNull()
  select(0, 5)
  expect(bar()).not.toBeNull()
  press('New in vivo')
  expect(coded()).toEqual([[0, 5, ['First']]])
  expect(bar()).toBeNull()
})

it('keeps the passage while a code is searched for, and lets go of it when closed', () => {
  select(6, 12)
  goToSearch()
  expect(bar()).not.toBeNull()
  expect(usePendingSelectionStore.getState().selection).toMatchObject({ selectedText: 'second' })
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
  expect(bar()).toBeNull()
  expect(usePendingSelectionStore.getState().selection).toBeNull()
})

it('gives New the passage it shows, but never a later New Code', () => {
  select(6, 12)
  goToSearch()
  press('New')
  expect(selectionForNewCode()).toMatchObject({ selectedText: 'second' })
  expect(selectionForNewCode()).toBeNull()
})

it('stays closed for the same passage and comes back for another', () => {
  select(0, 5)
  act(() => bar()!.querySelector<HTMLElement>('.qc-close')!.click())
  expect(bar()).toBeNull()
  select(6, 12)
  expect(bar()).not.toBeNull()
})
