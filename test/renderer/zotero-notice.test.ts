import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '../../src/renderer/i18n'
import { reportAnnotations } from '../../src/renderer/labiia/zotero-annotations-import'

// The notice after a Zotero import tells a result, not an error: all its text
// is in the middle of the window and none in the title bar. The program puts
// what comes before the first blank line in the title bar (page_dialog).
const parts = (found: number, notFound: number): { title: string; body: string } => {
  const showMessage = vi.fn()
  vi.stubGlobal('window', { api: { showMessage } })
  reportAnnotations({ found, notFound })
  const message = showMessage.mock.calls[0][0] as string
  const at = message.indexOf('\n\n')
  return { title: message.slice(0, at), body: message.slice(at + 2) }
}

describe('the notice after a Zotero import', () => {
  beforeAll(async () => { await i18n.changeLanguage('pt-BR') })
  afterEach(() => { vi.unstubAllGlobals() })

  it('has no text in the title bar when nothing came in', () => {
    // Not empty: Windows would show the program's file name instead.
    expect(parts(0, 0)).toEqual({ title: ' ', body: 'Nenhum grifo do Zotero foi importado.' })
  })

  it('keeps the count and the passages not found together in the middle', () => {
    const { title, body } = parts(25, 1)
    expect(title).toBe(' ')
    expect(body).toMatch(/^25 grifos do Zotero entraram como citações\.\n\n1 grifo não foi achado/)
  })
})
