/**
 * Anthropic Messages API, streamed, with `max_tokens: 64000`.
 *
 * Thinking is asked as `thinking: {type: 'adaptive'}` with
 * `output_config: {effort}`; never `budget_tokens` nor a forced
 * `tool_choice`, which current models refuse. The assistant's content
 * blocks, thinking included, are replayed unchanged on the next call.
 */
import type { ModelConfig, ModelReply, ServiceId, ToolCall, ToolSpec, Turn } from './types'
import { ContextError, LimitError, ProviderError, describe, isContextOverflow, safeCode } from './errors'
import { isObject, makeOpaque, num, ownOpaque, parseArguments, parseObject, readLines, sseData } from './stream'

export const ANTHROPIC_VERSION = '2023-06-01'
export const ANTHROPIC_MAX_TOKENS = 64000
/** What a model that refuses `ANTHROPIC_MAX_TOKENS` is asked again with, once. */
export const ANTHROPIC_FALLBACK_MAX_TOKENS = 32000

export function anthropicHeaders(key: string): Record<string, string> {
  return {
    'x-api-key': key,
    'anthropic-version': ANTHROPIC_VERSION,
    'content-type': 'application/json',
    accept: 'text/event-stream'
  }
}

type Message = { role: 'user' | 'assistant'; content: unknown[] }

function anthropicMessages(service: ServiceId, turns: Turn[]): Message[] {
  const messages: Message[] = []
  // Consecutive user content (tool results, then a new instruction) goes in
  // one message: the API expects the roles to alternate.
  const pushUser = (blocks: unknown[]): void => {
    const last = messages[messages.length - 1]
    if (last && last.role === 'user') last.content.push(...blocks)
    else messages.push({ role: 'user', content: blocks })
  }
  for (const turn of turns) {
    if (turn.role === 'user') {
      pushUser([{ type: 'text', text: turn.content }])
    } else if (turn.role === 'tool') {
      pushUser(
        turn.results.map((result) => ({
          type: 'tool_result',
          tool_use_id: result.toolCallId,
          content: result.content,
          ...(result.isError ? { is_error: true } : {})
        }))
      )
    } else {
      const own = ownOpaque(turn, service)
      const content: unknown[] = Array.isArray(own)
        ? own
        : [
            ...(turn.content ? [{ type: 'text', text: turn.content }] : []),
            ...turn.toolCalls.map((call) => ({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments }))
          ]
      if (content.length) messages.push({ role: 'assistant', content })
    }
  }
  return messages
}

export function buildAnthropicBody(
  service: ServiceId,
  cfg: ModelConfig,
  system: string,
  turns: Turn[],
  tools: ToolSpec[]
): { body: Record<string, unknown>; effortKeys: string[] } {
  const body: Record<string, unknown> = {
    model: cfg.model,
    max_tokens: ANTHROPIC_MAX_TOKENS,
    stream: true,
    messages: anthropicMessages(service, turns),
    thinking: { type: 'adaptive' },
    output_config: { effort: cfg.effort }
  }
  if (system) body.system = system
  if (tools.length) body.tools = tools.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }))
  return { body, effortKeys: ['thinking', 'output_config'] }
}

function streamError(service: ServiceId, raw: unknown): Error {
  const error = isObject(raw) ? raw : {}
  const code = safeCode(error.type)
  const message = typeof error.message === 'string' ? error.message : undefined
  if (isContextOverflow(code, message)) return new ContextError(describe(service, undefined, code ?? 'context_length_exceeded'))
  if (code === 'rate_limit_error') return new LimitError(describe(service, undefined, code))
  return new ProviderError(describe(service, undefined, code ?? 'stream_failed'), {
    code,
    retryable: code === undefined || code === 'overloaded_error' || code === 'api_error'
  })
}

export async function readAnthropicReply(res: Response, service: ServiceId): Promise<ModelReply> {
  let blocks: Record<string, unknown>[] = []
  const json = new Map<number, string>()
  let stopReason: string | undefined
  let inputTokens = 0
  let outputTokens = 0
  let completed = false
  const inputOf = (usage: unknown): number =>
    isObject(usage) ? num(usage.input_tokens) + num(usage.cache_creation_input_tokens) + num(usage.cache_read_input_tokens) : 0

  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    const data = parseObject(await res.text())
    if (!data) throw new ProviderError(`${service}: malformed reply`, { code: 'bad_reply', retryable: true })
    if (data.type === 'error') throw streamError(service, data.error)
    blocks = Array.isArray(data.content) ? (data.content.filter(isObject) as Record<string, unknown>[]) : []
    stopReason = typeof data.stop_reason === 'string' ? data.stop_reason : undefined
    inputTokens = inputOf(data.usage)
    outputTokens = isObject(data.usage) ? num(data.usage.output_tokens) : 0
    completed = true
  } else {
    await readLines(res, service, (line) => {
      const data = sseData(line)
      if (!data) return false
      const index = typeof data.index === 'number' ? data.index : -1
      switch (data.type) {
        case 'message_start':
          if (isObject(data.message)) inputTokens = inputOf(data.message.usage)
          break
        case 'content_block_start':
          if (index >= 0 && isObject(data.content_block)) {
            blocks[index] = structuredClone(data.content_block)
            if (blocks[index].type === 'tool_use') json.set(index, '')
          }
          break
        case 'content_block_delta': {
          const block = blocks[index]
          const delta = isObject(data.delta) ? data.delta : {}
          if (!block) break
          if (delta.type === 'text_delta' && typeof delta.text === 'string') block.text = String(block.text ?? '') + delta.text
          else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string')
            block.thinking = String(block.thinking ?? '') + delta.thinking
          else if (delta.type === 'signature_delta' && typeof delta.signature === 'string')
            block.signature = String(block.signature ?? '') + delta.signature
          else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string')
            json.set(index, (json.get(index) ?? '') + delta.partial_json)
          else if (delta.type === 'citations_delta' && delta.citation !== undefined)
            block.citations = [...(Array.isArray(block.citations) ? block.citations : []), delta.citation]
          break
        }
        case 'content_block_stop':
          if (blocks[index] && json.has(index)) blocks[index].input = parseArguments(json.get(index))
          break
        case 'message_delta':
          if (isObject(data.delta) && typeof data.delta.stop_reason === 'string') stopReason = data.delta.stop_reason
          if (isObject(data.usage)) outputTokens = num(data.usage.output_tokens)
          break
        case 'message_stop':
          completed = true
          return true
        case 'error':
          throw streamError(service, data.error)
      }
      return false
    })
    blocks = blocks.filter(isObject)
  }
  if (!completed) throw new ProviderError(`${service}: stream ended before message_stop`, { code: 'incomplete_stream', retryable: true })

  let text = ''
  const toolCalls: ToolCall[] = []
  for (const block of blocks) {
    if (block.type === 'text' && typeof block.text === 'string') text += block.text
    if (block.type === 'tool_use') {
      toolCalls.push({ id: String(block.id ?? `toolu_${toolCalls.length}`), name: String(block.name ?? ''), arguments: parseArguments(block.input) })
    }
  }
  let stop: ModelReply['stop'] = toolCalls.length ? 'tool' : 'end'
  if (stopReason === 'refusal') stop = 'refusal'
  else if (!toolCalls.length && (stopReason === 'max_tokens' || stopReason === 'model_context_window_exceeded')) stop = 'length'
  return {
    turn: { role: 'assistant', content: text, toolCalls, opaque: makeOpaque(service, blocks) },
    stop,
    usage: { inputTokens, outputTokens }
  }
}
