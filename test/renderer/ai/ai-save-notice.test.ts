// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))

import { t } from '../../../src/renderer/i18n'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { StatusBar } from '../../../src/renderer/components/StatusBar'
import { checkAiSaveSkipped, useAiSaveNotice } from '../../../src/renderer/labiia/ai/ai-save-notice'

// Files of AI analyses a save left out of the project file stay only on this
// computer: after the save, the status bar says how many in one line, for
// the project file that was saved, until a save leaves nothing out.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FILE = 'C:/pesquisa/projeto.qdpx'
let root: Root
let host: HTMLDivElement

async function render() {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(StatusBar)) })
}

const notice = () => document.querySelector('[data-testid="ai-save-skipped"]')

beforeEach(() => {
  invoke.mockReset()
  useAiSaveNotice.setState({ filePath: null, count: 0, first: [] })
  useProjectStore.setState({ filePath: FILE, isDirty: false })
})

afterEach(async () => {
  await act(async () => { root?.unmount() })
  host?.remove()
})

describe('AI files left out of the project file', () => {
  it('a save that left files out shows how many, with the first names as the tooltip', async () => {
    invoke.mockResolvedValueOnce({ count: 7, first: ['a1/grande-0.bin', 'a1/grande-1.bin'] })
    await render()
    expect(notice()).toBeNull()
    await act(async () => { await checkAiSaveSkipped(FILE) })
    expect(invoke).toHaveBeenCalledWith('ai_save_skipped', { filePath: FILE })
    expect(notice()!.textContent).toBe(t('labiia.ai.save.skipped', { count: 7 }))
    expect(notice()!.getAttribute('title')).toBe('a1/grande-0.bin\na1/grande-1.bin')
    // The next save that leaves nothing out clears it.
    invoke.mockResolvedValueOnce({ count: 0, first: [] })
    await act(async () => { await checkAiSaveSkipped(FILE) })
    expect(notice()).toBeNull()
  })

  it('the notice belongs to the project file that was saved', async () => {
    invoke.mockResolvedValueOnce({ count: 2, first: ['a1/x.bin', 'a1/y.bin'] })
    await render()
    await act(async () => { await checkAiSaveSkipped(FILE) })
    expect(notice()).not.toBeNull()
    act(() => { useProjectStore.setState({ filePath: 'C:/outro/projeto.qdpx' }) })
    expect(notice()).toBeNull()
  })

  it('an answer that is not a count shows nothing', async () => {
    invoke.mockResolvedValueOnce({ count: 'muitos', first: 'a1/x.bin' })
    await render()
    await act(async () => { await checkAiSaveSkipped(FILE) })
    expect(notice()).toBeNull()
  })
})
