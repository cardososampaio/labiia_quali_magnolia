// @vitest-environment jsdom
// The "Recognize text…" window from end to end, with the program's commands
// and the drawing of pages stood in for.

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const calls: [string, Record<string, unknown> | undefined][] = []
let answer: (command: string, args?: Record<string, unknown>) => unknown

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn((command: string, args?: Record<string, unknown>) => {
    calls.push([command, args])
    return Promise.resolve(answer(command, args))
  })
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: () => ({ listen: () => Promise.resolve(() => {}) }) }))
vi.mock('../../src/renderer/labiia/ocr/pages', () => {
  const canvas = () => ({ width: 100, height: 100, toDataURL: () => 'data:image/png;base64,AAAA' })
  return {
    pngBase64: () => 'AAAA',
    openPageSource: () => Promise.resolve({
      kind: 'pdf', count: 3,
      size: () => Promise.resolve({ width: 100, height: 100 }),
      drawForReading: () => Promise.resolve({ canvas: canvas(), dpi: 200 }),
      drawForShowing: () => Promise.resolve({ canvas: canvas(), dpi: 72 }),
      textless: () => Promise.resolve([2, 3]),
      close: () => {}
    })
  }
})

import '../../src/renderer/i18n'
import { OcrHost } from '../../src/renderer/labiia/ocr/entry-points'
import { openOcr, useOcr, useOcrExtra } from '../../src/renderer/labiia/ocr/store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const paragraphs = [[[{ text: 'Lido.', confidence: 40, box: [0, 0, 10, 10] }]]]
const better = [[[{ text: 'Melhor.', confidence: 95, box: [0, 0, 10, 10] }]]]
const commands = () => calls.map(([c]) => c)
let root: Root
let host: HTMLDivElement

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
}
const button = (name: RegExp): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''))!
const click = async (el: Element): Promise<void> => {
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}

beforeEach(async () => {
  calls.length = 0
  answer = (command) =>
    command === 'labiia_ocr_status' ? [{ code: 'eng', size: 4_113_088, installed: false }, { code: 'por', size: 1_982_756, installed: false }]
    : command === 'labiia_ocr_recognize' ? { paragraphs }
    : command === 'labiia_ocr_extra_status' ? { size: 12_731_031, installed: false }
    : command === 'labiia_ocr_extra_download' ? { size: 12_731_031, installed: true }
    : command === 'labiia_ocr_extra_remove' ? { size: 12_731_031, installed: false }
    : command === 'labiia_ocr_extra_turn' ? { quarters: 0, degrees: 0 }
    : command === 'labiia_ocr_extra_read' ? { paragraphs: better }
    : null
  ;(window as unknown as { api: unknown }).api = { askConfirm: () => Promise.resolve(true) }
  useProjectStore.setState({ filePath: null, checkoutMarker: null, newerFormat: false })
  useDocumentStore.setState({
    sources: [{ guid: 'PDF', name: 'Ata', sourceType: 'pdf', selections: [], formatData: { pdfFilePath: 'x' } as never }],
    sourceContents: { PDF: '' }, folders: [], sourceFolder: {}, openTabs: [], viewedDocumentGuid: null
  })
  act(() => { useOcr.setState({ target: null }) })
  document.body.innerHTML = ''
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => { root.render(createElement(OcrHost)) })
  await act(async () => { openOcr('PDF') })
  await settle()
})

describe('the recognition window', () => {
  it('asks before downloading, reads every page and makes the document', async () => {
    expect(host.textContent).toContain('MB')
    expect(commands()).not.toContain('labiia_ocr_download')
    await click(button(/download|baixar/i))
    expect(commands().filter((c) => c === 'labiia_ocr_download')).toHaveLength(1)
    const pages = calls.filter(([c]) => c === 'labiia_ocr_recognize').map(([, a]) => a!.page as { jobId: string; dpi: number })
    expect(pages).toHaveLength(3)
    expect(new Set(pages.map((p) => p.jobId)).size).toBe(1)
    expect(commands()).toContain('labiia_ocr_release')
    expect(host.querySelector('textarea')!.value).toBe('Lido.')
    expect(host.querySelector('.ocr-backdrop mark')!.textContent).toBe('Lido.')

    await click(button(/create text|criar documento/i))
    const sources = useDocumentStore.getState().sources
    expect(sources).toHaveLength(2)
    expect(useDocumentStore.getState().sourceContents[sources[1].guid]).toContain('Lido.')
    expect(useOcr.getState().target).toBeNull()
  })

  it('leaves the second reader alone unless it is chosen', async () => {
    await click(button(/download|baixar/i))
    expect(commands().filter((c) => c.startsWith('labiia_ocr_extra') && c !== 'labiia_ocr_extra_status')).toEqual([])
  })

  it('reads difficult pages with both readers, after bringing the second one', async () => {
    await click(host.querySelectorAll('input[name="ocr-reader"]')[1])
    expect(host.textContent).toContain('PaddleOCR')
    expect(host.textContent).toContain('huggingface.co')
    await click(button(/download|baixar/i))
    expect(commands().filter((c) => c === 'labiia_ocr_extra_download')).toHaveLength(1)
    expect(commands().filter((c) => c === 'labiia_ocr_extra_read')).toHaveLength(3)
    // Turned upright before Tesseract reads it.
    expect(commands().indexOf('labiia_ocr_extra_turn')).toBeLessThan(commands().indexOf('labiia_ocr_recognize'))
    expect(host.querySelector('textarea')!.value).toBe('Melhor.')
  })

  it('offers the second reader for the pages that came out badly, and keeps those already checked', async () => {
    answer = ((before) => (command: string, args?: Record<string, unknown>) =>
      command === 'labiia_ocr_recognize' ? { paragraphs: [] } : before(command, args))(answer)
    await click(button(/download|baixar/i))
    const box = [...host.querySelectorAll('label.ocr-check')].find((l) => /image|imagem/i.test(l.textContent ?? ''))!.querySelector('input')!
    await click(box)
    expect(commands()).not.toContain('labiia_ocr_extra_download')
    await click(button(/read again|ler de novo/i))
    expect(commands().filter((c) => c === 'labiia_ocr_extra_read')).toHaveLength(2)
    expect(host.querySelector('textarea')!.value).toBe('')
    await click(button(/next$|próxima$/i))
    expect(host.querySelector('textarea')!.value).toBe('Melhor.')
    expect(button(/read again|ler de novo/i)).toBeUndefined()
  })

  it('stops the reading when its project is closed', async () => {
    let finish!: (value: unknown) => void
    const before = answer
    answer = (command, args) => (command === 'labiia_ocr_recognize' ? new Promise((r) => { finish = r }) : before(command, args))
    await click(button(/download|baixar/i))
    await act(async () => { useDocumentStore.getState().clearAll() })
    await settle()
    expect(commands()).toContain('labiia_ocr_cancel')
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    await act(async () => { finish({ paragraphs }) })
    await settle()
    // No further page is read for a window that is gone.
    expect(commands().filter((c) => c === 'labiia_ocr_recognize')).toHaveLength(1)
  })
})

describe('the second reader', () => {
  it('is downloaded and removed from its own window', async () => {
    await act(async () => { useOcr.setState({ target: null }); useOcrExtra.setState({ open: true }) })
    await settle()
    expect(commands()).not.toContain('labiia_ocr_extra_download')
    await click(button(/download/i))
    expect(commands()).toContain('labiia_ocr_extra_download')
    await click(button(/remove/i))
    expect(commands()).toContain('labiia_ocr_extra_remove')
    expect(button(/download/i)).toBeDefined()
    await click(button(/close/i))
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })
})
