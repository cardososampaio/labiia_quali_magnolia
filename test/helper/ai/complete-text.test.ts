import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), register: vi.fn() }))

import { agentDeps } from '../../../src/helper/ai/agent'
import { completeText } from '../../../src/helper/ai/complete-text'

// One answer to one message, with no tools: the window sends the model, the
// system text and the message, and gets back only the answer's text.

const original = agentDeps.complete

afterEach(() => {
  agentDeps.complete = original
})

describe('ai.complete', () => {
  it('sends one message with no tools and returns the answer text', async () => {
    const complete = vi.fn(async () => ({ turn: { role: 'assistant' as const, content: '  Definição.  ', toolCalls: [] }, stop: 'end' as const }))
    agentDeps.complete = complete
    const answer = await completeText({ model: { service: 'openai', model: ' m1 ', effort: 'xhigh', contextTokens: 1000 }, system: 'S', prompt: 'P' })
    expect(answer).toEqual({ text: 'Definição.' })
    const [model, system, turns, tools] = complete.mock.calls[0] as unknown as [unknown, string, unknown[], unknown[]]
    expect(model).toEqual({ service: 'openai', model: 'm1', effort: 'xhigh', contextTokens: 1000 })
    expect(system).toBe('S')
    expect(turns).toEqual([{ role: 'user', content: 'P' }])
    expect(tools).toEqual([])
  })

  it('refuses an unknown service, a missing model and empty texts before calling', async () => {
    const complete = vi.fn()
    agentDeps.complete = complete
    await expect(completeText({ model: { service: 'nope', model: 'm' }, system: 'S', prompt: 'P' })).rejects.toThrow('unknown-service')
    await expect(completeText({ model: { service: 'openai', model: ' ' }, system: 'S', prompt: 'P' })).rejects.toThrow('invalid-model')
    await expect(completeText({ model: { service: 'openai', model: 'm' }, system: '', prompt: 'P' })).rejects.toThrow('invalid-system')
    await expect(completeText({ model: { service: 'openai', model: 'm' }, system: 'S', prompt: ' ' })).rejects.toThrow('invalid-prompt')
    expect(complete).not.toHaveBeenCalled()
  })
})
