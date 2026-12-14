// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

const invoke = vi.fn(async () => undefined)
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...(a as [])) }))

import { useAiStore } from '../../../src/renderer/stores/ai-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { answerAppCall } from '../../../src/renderer/utils/ai/apps'

// An AI app on this computer reads a project only after the researcher
// allows it in this program, for this project, while the program is open.
// The allowance is not saved in the project file: a project received from
// someone else, or opened again later, does not let AI apps in by itself.

const replies: Record<string, { content: string; isError: boolean }> = {}
let n = 0
const ask = (name = 'list_documents', session = 's1') => {
  const callId = `c${++n}`
  answerAppCall({ callId, session, client: 'claude-ai', name, input: {} })
  return replies[callId]!
}
const refusedAsNotAllowed = (r: { content: string; isError: boolean }) => r.isError && /hasn't yet let AI apps use this project/.test(r.content)

beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = {
    mcpReply: async (callId: string, content: string, isError: boolean) => {
      replies[callId] = { content, isError }
    }
  }
  useProjectStore.setState({ filePath: 'C:/projetos/inventado.qdpx', name: 'inventado' } as never)
  useAiStore.getState().setProjectAi(undefined)
})

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('AI apps and the project they may read', () => {
  it('a project whose file says AI apps were allowed does not let them in when opened', async () => {
    useAiStore.getState().setProjectAi({ appsAllowed: true, sessions: [], proposals: [], createdCodes: {} } as never)
    expect(useAiStore.getState().appsAllowed).toBeFalsy()
    const r = ask()
    await flush()
    expect(refusedAsNotAllowed(r)).toBe(true)
    expect(useAiStore.getState().appRequest).toBe('Claude Desktop')
  })

  it('allowing lasts while the project stays open, is not written to the file and ends at once when taken back', async () => {
    useAiStore.getState().allowApps(true)
    expect(useAiStore.getState().projectAi().appsAllowed).toBeUndefined()
    let r = ask()
    await flush()
    expect(r.isError).toBe(false)
    // A second app connection is let in too: the allowance is the project's.
    r = ask('list_codes', 's2')
    await flush()
    expect(r.isError).toBe(false)

    useAiStore.getState().allowApps(false)
    r = ask()
    await flush()
    expect(refusedAsNotAllowed(r)).toBe(true)
  })

  it('opening another project asks again', async () => {
    useAiStore.getState().allowApps(true)
    useProjectStore.setState({ filePath: 'C:/projetos/outro.qdpx', name: 'outro' } as never)
    useAiStore.getState().setProjectAi({ sessions: [], proposals: [], createdCodes: {} } as never)
    const r = ask()
    await flush()
    expect(refusedAsNotAllowed(r)).toBe(true)
  })
})
