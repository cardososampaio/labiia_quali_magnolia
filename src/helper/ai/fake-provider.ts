/**
 * A stand-in for `complete` that follows a script of replies and records
 * every request, so tests can check what each turn sent. Only tests use it:
 * no production path imports this file.
 */
import type { CompleteOptions, ModelConfig, ModelReply, ToolCall, ToolSpec, Turn } from './providers/types'

export interface FakeRequest {
  model: ModelConfig
  system: string
  turns: Turn[]
  tools: ToolSpec[]
  sessionId: string
}

/** A reply, an error to throw, or a function of the request giving either. */
export type FakeStep = ModelReply | Error | ((request: FakeRequest) => ModelReply | Error)

export interface FakeProvider {
  complete: (model: ModelConfig, system: string, turns: Turn[], tools: ToolSpec[], opts: CompleteOptions) => Promise<ModelReply>
  requests: FakeRequest[]
}

export function fakeProvider(script: FakeStep[]): FakeProvider {
  const requests: FakeRequest[] = []
  const complete: FakeProvider['complete'] = async (model, system, turns, tools, opts) => {
    // A copy: the agent's list of turns keeps growing after the call.
    const request: FakeRequest = structuredClone({ model, system, turns, tools, sessionId: opts.sessionId })
    requests.push(request)
    const step = script[requests.length - 1]
    if (step === undefined) throw new Error('fake provider: script exhausted')
    const out = typeof step === 'function' ? step(request) : step
    if (out instanceof Error) throw out
    return structuredClone(out)
  }
  return { complete, requests }
}

let nextId = 1

/** A reply without tool calls. */
export function say(content: string, extra: Partial<Omit<ModelReply, 'turn'>> = {}): ModelReply {
  return { turn: { role: 'assistant', content, toolCalls: [] }, stop: 'end', ...extra }
}

/** A reply that calls the given tools, in order. */
export function callTools(
  calls: [name: string, args: Record<string, unknown>][],
  extra: Partial<Omit<ModelReply, 'turn'>> = {}
): ModelReply {
  const toolCalls: ToolCall[] = calls.map(([name, args]) => ({ id: `call-${nextId++}`, name, arguments: args }))
  return { turn: { role: 'assistant', content: '', toolCalls }, stop: 'tool', ...extra }
}
