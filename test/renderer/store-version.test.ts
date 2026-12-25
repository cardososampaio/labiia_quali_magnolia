// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

// The Microsoft Store does not accept contributions by Pix, and asks for a
// way to report what an AI writes. The other versions keep the Pix.
describe('The Microsoft Store version', () => {
  beforeEach(() => { vi.resetModules(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
  afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

  it.each([[true, false], [undefined, true]])('with the Store mark %s, offers contributions: %s', async (mark, offered) => {
    vi.stubGlobal('api', { loadPreferences: async () => null })
    if (mark) vi.stubGlobal('__LABIIA_STORE__', mark)
    const { i18n } = await import('../../src/renderer/i18n')
    await i18n.changeLanguage('pt-BR')
    const { PreferencesWindow } = await import('../../src/renderer/components/Preferences/PreferencesWindow')
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    await act(async () => { root.render(createElement(PreferencesWindow as never, { onClose: () => {} } as never)) })
    const names = [...host.querySelectorAll('[role=tab]')].map((x) => x.textContent)
    expect(names.length).toBeGreaterThan(3)
    expect(names.includes(i18n.t('prefs.cat.support'))).toBe(offered)
    await act(async () => { root.unmount() })
  })

  it('reports AI content on a page that carries nothing of the project', async () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const { ReportAiContent } = await import('../../src/renderer/labiia/ReportAiContent')
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    await act(async () => { root.render(createElement(ReportAiContent)) })
    await act(async () => { host.querySelector('button')!.click() })
    expect(open).toHaveBeenCalledWith('https://github.com/cardososampaio/labiia_quali_magnolia/issues/new', '_blank')
    await act(async () => { root.unmount() })
  })
})
