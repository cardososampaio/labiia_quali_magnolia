// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { i18n } from '../../src/renderer/i18n'
import { SupportPanel } from '../../src/renderer/labiia/SupportPanel'
import { PIX_KEY } from '../../src/renderer/labiia/config'

// The Pix key is an email address: the screen names who receives, and the
// address is only given when the person asks for it with the Copy button.
describe('Support labiia_quali', () => {
  let root: Root
  let host: HTMLElement
  const open = async (writeText: (s: string) => Promise<void>): Promise<void> => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    await act(async () => { root.render(createElement(SupportPanel)) })
  }
  beforeAll(async () => { await i18n.changeLanguage('pt-BR') })
  afterEach(async () => { await act(async () => { root.unmount() }); host.remove(); vi.unstubAllGlobals() })

  it('names who receives and copies the key without showing it', async () => {
    const writeText = vi.fn(async () => {})
    await open(writeText)
    expect(host.textContent).toContain('Faça um Pix para Professor Rafael Cardoso Sampaio (UFPE)')
    expect(host.innerHTML).not.toContain(PIX_KEY)
    await act(async () => { host.querySelector('button')!.click() })
    expect(writeText).toHaveBeenCalledWith(PIX_KEY)
    expect(host.textContent).toContain('Chave copiada.')
    expect(host.innerHTML).not.toContain(PIX_KEY)
  })

  it('gives the key to type when the computer refuses the copy', async () => {
    await open(async () => { throw new Error('denied') })
    await act(async () => { host.querySelector('button')!.click() })
    expect(host.querySelector('[role=status]')!.textContent).toContain(PIX_KEY)
  })
})
