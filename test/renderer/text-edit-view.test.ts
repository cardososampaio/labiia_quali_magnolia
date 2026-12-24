// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PlainTextSelection, SourceType, TextSource } from '../../src/renderer/models/types'
import { t } from '../../src/renderer/i18n'
import { TextDocumentPane } from '../../src/renderer/components/DocumentViewer/TextDocumentPane'
import { DocumentToolbarContext } from '../../src/renderer/components/DocumentViewer/DocumentToolbar'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTextEdit } from '../../src/renderer/labiia/text-edit/session'

// The switch for editing is explicit and on the document's bar; while it's on,
// the reader gives way to a text field, and leaving is by Done or Cancel.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver
globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof IntersectionObserver

const TEXT = 'A escola abre cedo.\nO posto fica longe.'
let root: Root
let host: HTMLElement
let bar: HTMLElement

function show(sourceType: SourceType, pane: 'primary' | 'secondary' = 'primary'): void {
  const source = useDocumentStore.getState().sources[0]
  act(() => root.render(createElement(DocumentToolbarContext.Provider, { value: { start: null, end: bar } },
    createElement(TextDocumentPane, { source, content: TEXT, sourceType, pane, active: pane === 'primary', onActivate: () => {} }))))
}
const button = (label: string): HTMLButtonElement | undefined =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent === t(label))
const press = (label: string): void => { act(() => button(label)!.click()) }
const field = () => host.querySelector('textarea.labiia-text-edit-field') as HTMLTextAreaElement | null
const type = (value: string): void => {
  act(() => {
    field()!.value = value
    field()!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = { showMessage: vi.fn(async () => {}), askConfirm: vi.fn(async () => true) }
  document.body.innerHTML = ''
  host = document.body.appendChild(document.createElement('div'))
  bar = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  useTextEdit.setState({ editing: null, changed: false, review: null, concluding: false })
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [] })
  useDocumentStore.setState({
    sources: [{ guid: 'DOC', name: 'Grupo', sourceType: 'text', selections: [
      { guid: 'S', startPosition: 22, endPosition: 27, codings: [{ guid: 'c', codeGuid: 'A' }] } as PlainTextSelection
    ] } as TextSource],
    sourceContents: { DOC: TEXT }, viewedDocumentGuid: 'DOC'
  })
})

describe('the switch for editing a document’s text', () => {
  it('is offered for text and Markdown only', () => {
    show('note')
    expect(button('labiia.textEdit.button')).toBeUndefined()
    show('text')
    expect(button('labiia.textEdit.button')!.getAttribute('aria-pressed')).toBe('false')
    expect(field()).toBeNull()
  })

  it('swaps the reader for a text field holding the text, and back on Cancel', async () => {
    show('text')
    press('labiia.textEdit.button')
    expect(field()!.value).toBe(TEXT)
    expect(field()!.getAttribute('aria-label')).toContain('Grupo')
    expect(button('labiia.textEdit.button')!.getAttribute('aria-pressed')).toBe('true')
    await act(async () => button('common.cancel')!.click())
    expect(field()).toBeNull()
    expect(host.textContent).toContain('A escola abre cedo.')
  })

  it('keeps what was typed when the document is shown again', () => {
    show('text')
    press('labiia.textEdit.button')
    type('Antes. ' + TEXT)
    act(() => root.render(null))
    show('text')
    expect(field()!.value).toBe('Antes. ' + TEXT)
  })

  it('shows only a notice in the other half of a split view', () => {
    show('text')
    press('labiia.textEdit.button')
    show('text', 'secondary')
    expect(field()).toBeNull()
    expect(host.textContent).toContain(t('labiia.textEdit.otherHalf'))
  })

  it('warns before concluding an edit that loses a coded passage', async () => {
    show('text')
    press('labiia.textEdit.button')
    type('A escola abre cedo.')
    press('labiia.textEdit.done')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(t('labiia.textEdit.review.lost', { count: 1 }))
    press('labiia.textEdit.review.back')
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(useDocumentStore.getState().sourceContents.DOC).toBe(TEXT)
    press('labiia.textEdit.done')
    await act(async () => button('labiia.textEdit.review.continue')!.click())
    expect(useDocumentStore.getState().sourceContents.DOC).toBe('A escola abre cedo.')
    expect(field()).toBeNull()
  })
})
