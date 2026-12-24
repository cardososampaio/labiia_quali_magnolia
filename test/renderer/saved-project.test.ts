// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))

import { historyAfterSave, historyFor, rememberOpenedHistory, withHistory } from '../../src/renderer/labiia/code-history-model'
import { preparationAfterSave, preparationFor, rememberOpenedPreparation, withPreparation } from '../../src/renderer/labiia/corpus-prep-state'

// A file from another program may say neither who made the project nor when.
// The window saves it without its path: what is kept beside the stores must
// still be found, or the save would write an empty history over the real one.

const entry = { id: 'e1', at: '2026-01-02T10:00:00Z', user: 'Ana', action: 'created', origin: 'edit', codeGuid: 'A', codeName: 'Escola' }
const opened = (): any => ({
  filePath: 'C:/a.qdpx',
  labiiaCodeHistory: { version: 1, enabled: true, entries: [entry] },
  labiiaCorpusPreparation: { enabled: true, plurals: { enabled: true } }
})

describe('a project with neither creator nor creation date', () => {
  it('keeps its codes history and corpus preparation on every save', () => {
    rememberOpenedHistory(opened())
    rememberOpenedPreparation(opened())
    const before = preparationFor(opened())
    for (const data of [
      { project: { codes: [] } as any, filePath: 'C:/a.qdpx' },
      { project: { codes: [] } as any, currentFilePath: 'C:/a.qdpx' }
    ]) {
      expect((withHistory(data).project as any).labiiaCodeHistory.entries.map((e: any) => e.id)).toEqual(['e1'])
      expect(withPreparation(data).project).not.toEqual(data.project)
    }
    expect(preparationFor(opened())).toEqual(before)
  })

  it('takes both along to the path it is saved under', () => {
    rememberOpenedHistory(opened())
    rememberOpenedPreparation(opened())
    const before = preparationFor(opened())
    const data = { project: { codes: [] } as any, currentFilePath: 'C:/a.qdpx' }
    historyAfterSave(data, preparationAfterSave(data, 'C:/b.qdpx'))
    expect(historyFor({ filePath: 'C:/b.qdpx' }).entries.map((e) => e.id)).toEqual(['e1'])
    expect(preparationFor({ filePath: 'C:/b.qdpx' })).toEqual(before)
  })
})
