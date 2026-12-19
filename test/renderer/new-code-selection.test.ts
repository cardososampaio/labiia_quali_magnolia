// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TextDocumentPane } from '../../src/renderer/components/DocumentViewer/TextDocumentPane'
import { usePendingSelectionStore } from '../../src/renderer/stores/pending-selection-store'
import { selectionForNewCode } from '../../src/renderer/labiia/current-text-selection'
import type { TextSource } from '../../src/renderer/models/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('offers only the current passage to New Code, even when a click clears read-only text', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const selection = window.getSelection()!
  const target = selectionForNewCode
  const createRange = document.createRange.bind(document)
  const ranges = vi.spyOn(document, 'createRange').mockImplementation(() =>
    Object.assign(createRange(), { getClientRects: () => [new DOMRect(10, 10, 10, 15)] }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  try {
    await act(async () => root.render(createElement(TextDocumentPane, {
      source: { guid: 'doc', name: 'Example', selections: [] } as unknown as TextSource,
      content: 'First second First', sourceType: undefined, pane: 'primary', active: true, onActivate: vi.fn()
    })))
    const view = host.querySelector('.text-document')!
    const node = view.querySelector('[data-cpoffset="0"]')!.firstChild!
    const mouseUp = () => { view.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) }
    act(() => { selection.setBaseAndExtent(node, 0, node, 5); mouseUp() })
    expect(target()).toMatchObject({ selectedText: 'First', sourceGuid: 'doc' })
    // The browser can move or collapse the range before selectionchange fires.
    selection.setBaseAndExtent(node, 13, node, 18)
    expect(target()).toBeNull()
    selection.collapse(node, 6)
    expect(target()).toBeNull()
    act(() => { selection.setBaseAndExtent(node, 0, node, 5); mouseUp() })
    // The empty area below a short document does not receive text mouseup.
    act(() => { host.querySelector<HTMLElement>('[data-text-pane-scroller]')!.click() })
    expect(selection.isCollapsed).toBe(true)
    expect(target()).toBeNull()
    act(() => { selection.setBaseAndExtent(node, 0, node, 5); mouseUp() })
    act(() => { selection.collapse(node, 6); mouseUp() })
    expect(target()).toBeNull()
    act(() => { selection.setBaseAndExtent(node, 6, node, 12); mouseUp() })
    expect(target()).toMatchObject({ selectedText: 'second' })
    act(() => {
      selection.removeAllRanges()
      document.dispatchEvent(new Event('selectionchange'))
    })
    expect(target()).toBeNull()
    act(() => { selection.setBaseAndExtent(node, 0, node, 5); mouseUp() })
    expect(target()?.kind).toBe('text')
    act(() => root.render(null))
    expect(usePendingSelectionStore.getState().selection).toBeNull()
  } finally {
    act(() => root.unmount())
    host.remove()
    ranges.mockRestore()
    vi.unstubAllGlobals()
  }
})
