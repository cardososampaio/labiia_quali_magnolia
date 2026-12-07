import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: () => ({ listen: async () => () => {} }) }))

import { t } from '../../../src/renderer/i18n'
import { aiApi, exportError } from '../../../src/renderer/labiia/ai/ai-bridge'

// Exporting an analysis's files goes to the backend's export commands with
// the same arguments, and a refusal the person can act on is explained in
// the interface language: "access denied" names the same cause as a blocked
// import and ends with saving again elsewhere.

beforeEach(() => {
  invoke.mockReset()
})

describe('AI export bridge', () => {
  it('passes the analysis, file and format to the export commands', async () => {
    invoke.mockResolvedValue('D:/x/relatorio.docx')
    await expect(aiApi.exportFile('ac-1', 'saida/relatorio.md', 'docx')).resolves.toBe('D:/x/relatorio.docx')
    expect(invoke).toHaveBeenLastCalledWith('ai_export_file', { id: 'ac-1', path: 'saida/relatorio.md', format: 'docx' })
    invoke.mockResolvedValue(null)
    await expect(aiApi.exportAll('ac-1', 'zip')).resolves.toBeNull()
    expect(invoke).toHaveBeenLastCalledWith('ai_export_all', { id: 'ac-1', format: 'zip' })
    invoke.mockResolvedValue(false)
    await expect(aiApi.exportAllowed('ac-1', 'anonimizacao.json')).resolves.toBe(false)
    expect(invoke).toHaveBeenLastCalledWith('ai_export_allowed', { id: 'ac-1', path: 'anonimizacao.json' })
  })

  it('access denied names the cause and asks to save elsewhere', async () => {
    invoke.mockImplementation(async () => {
      throw 'access-denied'
    })
    await expect(aiApi.exportAll('ac-1', 'folder')).rejects.toThrow(t('labiia.ai.export.accessDenied'))
    expect((exportError('access-denied', true) as Error).message).toBe(t('labiia.ai.export.accessDeniedMac'))
    expect(t('labiia.ai.export.accessDenied')).not.toBe(t('labiia.importErrors.windowsDidNotLetLabiia'))
  })

  it('a destination inside the analysis folders is explained; other codes get the general text', async () => {
    invoke.mockImplementation(async () => { throw 'inside-analysis' })
    await expect(aiApi.exportFile('ac-1', 'a.md', 'txt')).rejects.toThrow(t('labiia.ai.export.insideAnalysis'))
    invoke.mockImplementation(async () => { throw 'not-exportable' })
    await expect(aiApi.exportFile('ac-1', 'estado.json', 'original')).rejects.toMatchObject({ code: 'not-exportable', message: t('labiia.ai.export.failed') })
  })
})
