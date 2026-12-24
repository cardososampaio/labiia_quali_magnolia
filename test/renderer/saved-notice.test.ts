// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAVED_NOTICE_MS, SavedNotice, announceSaved } from '../../src/renderer/labiia/SavedNotice'
import { useProjectStore } from '../../src/renderer/stores/project-store'

describe('the notice that the project was saved', () => {
  const host = document.createElement('div')
  let root: ReturnType<typeof createRoot>
  const shown = () => host.querySelector('[data-testid="saved-notice"]')
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    useProjectStore.setState({ name: 'Entrevistas' })
    root = createRoot(host)
    act(() => root.render(createElement(SavedNotice)))
  })
  afterEach(() => { act(() => root.unmount()); vi.useRealTimers() })

  it('names the project and leaves by itself', () => {
    expect(shown()).toBeNull()
    act(() => announceSaved())
    expect(shown()?.textContent).toContain('Entrevistas')
    act(() => { vi.advanceTimersByTime(SAVED_NOTICE_MS) })
    expect(shown()).toBeNull()
  })

  it('stays its whole time after the last of two saves in a row', () => {
    act(() => announceSaved())
    act(() => { vi.advanceTimersByTime(SAVED_NOTICE_MS - 100) })
    act(() => announceSaved())
    act(() => { vi.advanceTimersByTime(SAVED_NOTICE_MS - 100) })
    expect(shown()).not.toBeNull()
    act(() => { vi.advanceTimersByTime(100) })
    expect(shown()).toBeNull()
  })
})
