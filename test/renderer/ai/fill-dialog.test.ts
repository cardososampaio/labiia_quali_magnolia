// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))

import '../../../src/renderer/i18n'
import { t } from '../../../src/renderer/i18n'
import type { TextSource } from '../../../src/renderer/models/types'
import { FillDialog } from '../../../src/renderer/components/AI/FillDialog'
import { useAiStore } from '../../../src/renderer/stores/ai-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { useTagStore } from '../../../src/renderer/stores/tag-store'
import { EMPTY_DATA, STATE_FORMAT } from '../../../src/renderer/labiia/state/model'
import { loadLabiiaState } from '../../../src/renderer/labiia/state/store'

// The window of "Fill with AI" says how many calls it takes and writes nothing.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const settle = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)) })
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!

beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = {
    ai: {
      appFound: vi.fn(async () => ({ 'claude-code': true, antigravity: true })), keyStatus: vi.fn(async () => []), chatgptStatus: vi.fn(async () => null), settingsGet: vi.fn(async () => ({ ollamaUrl: 'http://localhost:11434' })),
      settingsSet: vi.fn(async () => ({})), listModels: vi.fn(async () => []), complete: vi.fn(async () => '')
    }
  }
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useDocumentStore.setState({
    sources: [{ guid: 'D1', name: 'Relato', sourceType: 'text', selections: [] }] as unknown as TextSource[],
    sourceContents: { D1: 'Moro em Curitiba.' }, folders: [], sourceFolder: {}
  } as never)
  useTagStore.setState({ categories: [{ guid: 'CITY', name: 'Cidade', type: 'text' }], tags: [] })
  loadLabiiaState({ format: STATE_FORMAT, ...EMPTY_DATA })
  useAiStore.getState().setProjectAi(undefined)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ''
})

describe('the window', () => {
  it('counts the calls, warns about a missing instruction and shows what will be sent', async () => {
    const onClose = vi.fn()
    await act(async () => root.render(createElement(FillDialog, {
      request: { kind: 'attributes', subjects: [{ kind: 'document', sourceGuid: 'D1' }], categoryGuids: ['CITY'] }, onClose
    })))
    await settle()
    const text = () => document.body.textContent ?? ''
    expect(text()).toContain(t('labiia.ai.fill.calls', { count: 1 }))
    expect(text()).toContain(t('labiia.ai.fill.noInstruction', { list: 'Cidade' }))
    // No service chosen yet: nothing can be run.
    expect(button(t('labiia.ai.fill.run')).disabled).toBe(true)
    await act(async () => button(t('labiia.ai.fill.preview')).click())
    expect(text()).toContain('Moro em Curitiba.')
    expect(useAiStore.getState().proposals).toEqual([])
  })
})
