// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest'

// A codebook file carries the codes' names and descriptions, which may quote a
// participant: with masking chosen, what the program is handed to write has
// neither the names nor the passages.

const invoke = vi.fn(async (..._: unknown[]): Promise<unknown> => null)
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main', setBackgroundColor: vi.fn(async () => {}), setTheme: vi.fn(async () => {}), listen: vi.fn(async () => () => {}), onThemeChanged: vi.fn(async () => () => {}) }) }))

vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))
vi.mock('@tauri-apps/api/event', () => ({ emit: vi.fn(), emitTo: vi.fn() }))
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ label: 'main', listen: vi.fn(async () => () => {}), setBackgroundColor: vi.fn(async () => {}), setTheme: vi.fn(async () => {}) })
}))
vi.mock('../../src/renderer/labiia/lexical-bridge', () => ({ lexicalApi: {} }))

let api: any

beforeAll(async () => {
  await import('../../src/renderer/platform/tauri-api')
  api = (window as any).api
  const { setAskDialog, setSnapshotProvider } = await import('../../src/renderer/labiia/redaction/ask')
  const { EMPTY_DATA } = await import('../../src/renderer/labiia/state/model')
  setAskDialog(async () => true)
  setSnapshotProvider(async () => ({
    codes: [], sources: [], copies: [],
    redaction: { ...EMPTY_DATA.redaction, terms: [{ text: 'Ana Souza', replacement: 'Pessoa 1' }] }
  }))
})

describe('the codebook file', () => {
  it('is handed to the program already masked', async () => {
    invoke.mockClear()
    invoke.mockResolvedValue(null)
    await api.exportCodebook([{ guid: 'C', name: 'Falas de Ana Souza', description: 'Ana Souza disse', children: [] }])
    const [command, args] = invoke.mock.calls.find((c) => c[0] === 'export_codebook')!
    expect(command).toBe('export_codebook')
    expect(JSON.stringify(args)).not.toContain('Souza')
    expect(JSON.stringify(args)).toContain('Pessoa 1')
  })
})
