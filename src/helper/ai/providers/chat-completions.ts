/**
 * OpenAI-style chat/completions, for Gemini, OpenRouter and OpenCode Go.
 *
 * The assistant message is rebuilt from the stream with every field the
 * service sent (Gemini puts thought signatures next to the tool calls) and
 * replayed as it came on the next call.
 */
import type { ModelConfig, ModelReply, ServiceId, ToolCall, ToolSpec, Turn } from './types'
import { ContextError, LimitError, ProviderError, describe, isContextOverflow, safeCode } from './errors'
import { isDone, isObject, makeOpaque, num, ownOpaque, parseArguments, parseObject, readLines, sseData } from './stream'

function chatMessages(service: ServiceId, system: string, turns: Turn[]): unknown[] {
  const messages: unknown[] = []
  if (system) messages.push({ role: 'system', content: system })
  for (const turn of turns) {
    if (turn.role === 'user') {
      messages.push({ role: 'user', content: turn.content })
    } else if (turn.role === 'assistant') {
      const own = ownOpaque(turn, service)
      if (isObject(own)) {
        messages.push(own)
        continue
      }
      const message: Record<string, unknown> = { role: 'assistant', content: turn.content || null }
      if (turn.toolCalls.length) {
        message.tool_calls = turn.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.arguments) }
        }))
      }
      messages.push(message)
    } else {
      for (const result of turn.results) {
        messages.push({ role: 'tool', tool_call_id: result.toolCallId, content: result.isError ? `ERROR: ${result.content}` : result.content })
      }
    }
  }
  return messages
}

export function buildChatBody(
  service: ServiceId,
  cfg: ModelConfig,
  system: string,
  turns: Turn[],
  tools: ToolSpec[]
): { body: Record<string, unknown>; effortKeys: string[] } {
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: chatMessages(service, system, turns),
    stream: true,
    stream_options: { include_usage: true },
    reasoning_effort: cfg.effort
  }
  if (tools.length) {
    body.tools = tools.map((tool) => ({
      type: 'function',
      function: { name: tool.name, description: tool.description, parameters: tool.parameters }
    }))
  }
  return { body, effortKeys: ['reasoning_effort'] }
}

/** Fields whose pieces replace each other instead of being joined. */
const REPLACED = new Set(['role', 'id', 'type', 'name', 'index'])

function mergeInto(target: Record<string, unknown>, delta: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(delta)) {
    if (value === null || value === undefined) continue
    if (key === 'tool_calls' && Array.isArray(value)) {
      mergeToolCalls(target, value)
      continue
    }
    const current = target[key]
    if (typeof value === 'string' && typeof current === 'string' && !REPLACED.has(key)) target[key] = current + value
    else if (Array.isArray(value) && Array.isArray(current)) target[key] = [...current, ...structuredClone(value)]
    else if (isObject(value) && isObject(current)) mergeInto(current, value)
    else target[key] = structuredClone(value)
  }
}

function mergeToolCalls(target: Record<string, unknown>, deltas: unknown[]): void {
  const calls = (Array.isArray(target.tool_calls) ? target.tool_calls : (target.tool_calls = [])) as Record<string, unknown>[]
  deltas.forEach((raw, position) => {
    if (!isObject(raw)) return
    const { index, ...rest } = raw
    const at = typeof index === 'number' ? index : position
    calls[at] ??= {}
    mergeInto(calls[at], rest)
  })
}

function chunkError(service: ServiceId, error: unknown): Error {
  const record = isObject(error) ? error : {}
  const code = safeCode(record.code) ?? safeCode(record.type) ?? safeCode(record.status)
  const status = typeof record.code === 'number' ? record.code : undefined
  const message = typeof record.message === 'string' ? record.message : typeof error === 'string' ? error : undefined
  if (isContextOverflow(code, message)) return new ContextError(describe(service, status, code ?? 'context_length_exceeded'))
  if (status === 429) return new LimitError(describe(service, status, code))
  return new ProviderError(describe(service, status, code ?? 'stream_failed'), {
    status,
    code,
    retryable: status === undefined || status >= 500
  })
}

export async function readChatReply(res: Response, service: ServiceId): Promise<ModelReply> {
  let message: Record<string, unknown> = { role: 'assistant' }
  let finish: string | undefined
  let usage: ModelReply['usage']
  let done = false
  const takeUsage = (raw: unknown): void => {
    if (isObject(raw)) usage = { inputTokens: num(raw.prompt_tokens), outputTokens: num(raw.completion_tokens) }
  }
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('text/event-stream')) {
    const data = parseObject(await res.text())
    if (!data) throw new ProviderError(`${service}: malformed reply`, { code: 'bad_reply', retryable: true })
    if (data.error) throw chunkError(service, data.error)
    const choice = Array.isArray(data.choices) && isObject(data.choices[0]) ? data.choices[0] : {}
    if (isObject(choice.message)) message = structuredClone(choice.message)
    if (typeof choice.finish_reason === 'string') finish = choice.finish_reason
    takeUsage(data.usage)
    done = true
  } else {
    await readLines(res, service, (line) => {
      if (isDone(line)) {
        done = true
        return true
      }
      const data = sseData(line)
      if (!data) return false
      if (data.error) throw chunkError(service, data.error)
      takeUsage(data.usage)
      const choice = Array.isArray(data.choices) && isObject(data.choices[0]) ? data.choices[0] : undefined
      if (!choice) return false
      if (isObject(choice.delta)) mergeInto(message, choice.delta)
      else if (isObject(choice.message)) mergeInto(message, choice.message)
      if (typeof choice.finish_reason === 'string') finish = choice.finish_reason
      return false
    })
    // Some services end the stream after the finish reason without [DONE].
    if (finish) done = true
  }
  if (!done) throw new ProviderError(`${service}: stream ended before completion`, { code: 'incomplete_stream', retryable: true })
  if (message.content === undefined) message.content = null
  const toolCalls: ToolCall[] = []
  if (Array.isArray(message.tool_calls)) {
    message.tool_calls.forEach((raw, i) => {
      if (!isObject(raw)) return
      if (typeof raw.id !== 'string' || !raw.id) raw.id = `call_${i}`
      const fn = isObject(raw.function) ? raw.function : {}
      toolCalls.push({ id: raw.id as string, name: typeof fn.name === 'string' ? fn.name : '', arguments: parseArguments(fn.arguments) })
    })
  }
  let stop: ModelReply['stop'] = 'end'
  if (toolCalls.length) stop = 'tool'
  else if (finish === 'length') stop = 'length'
  else if (finish === 'content_filter' || (typeof message.refusal === 'string' && message.refusal)) stop = 'refusal'
  return {
    turn: {
      role: 'assistant',
      content: typeof message.content === 'string' ? message.content : '',
      toolCalls,
      opaque: makeOpaque(service, message)
    },
    stop,
    ...(usage ? { usage } : {})
  }
}
