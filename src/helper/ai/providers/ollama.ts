/**
 * Ollama's native chat API (`<address>/api/chat`), streamed as JSON lines.
 * No key. The address comes from the settings; thinking is asked with
 * `think: true`, and the context size always with `options.num_ctx`: the
 * model's own context when its listing gave it, else
 * `OLLAMA_DEFAULT_CONTEXT_TOKENS`, the same number the run sizes its budgets
 * with. Ollama would otherwise cut a long conversation silently at its own
 * small default.
 */
import { contextTokensOf } from '../budget'
import type { ModelConfig, ModelReply, ServiceId, ToolCall, ToolSpec, Turn } from './types'
import { ContextError, ProviderError, isContextOverflow } from './errors'
import { isObject, makeOpaque, num, ownOpaque, parseArguments, parseObject, readLines } from './stream'

/** `<address>/api/chat`, from an http(s) address without query or credentials. */
export function ollamaChatUrl(address: string): string {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    throw new ProviderError('ollama: invalid address', { code: 'invalid_address' })
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || url.search) {
    throw new ProviderError('ollama: invalid address', { code: 'invalid_address' })
  }
  url.hash = ''
  const path = url.pathname.replace(/\/+$/, '').replace(/\/api$/, '')
  url.pathname = `${path}/api/chat`
  return url.toString()
}

function ollamaMessages(service: ServiceId, system: string, turns: Turn[]): unknown[] {
  const messages: unknown[] = []
  const names = new Map<string, string>()
  if (system) messages.push({ role: 'system', content: system })
  for (const turn of turns) {
    if (turn.role === 'user') {
      messages.push({ role: 'user', content: turn.content })
    } else if (turn.role === 'assistant') {
      for (const call of turn.toolCalls) names.set(call.id, call.name)
      const own = ownOpaque(turn, service)
      if (isObject(own)) {
        messages.push(own)
        continue
      }
      const message: Record<string, unknown> = { role: 'assistant', content: turn.content }
      if (turn.toolCalls.length) message.tool_calls = turn.toolCalls.map((call) => ({ function: { name: call.name, arguments: call.arguments } }))
      messages.push(message)
    } else {
      for (const result of turn.results) {
        messages.push({
          role: 'tool',
          content: result.isError ? `ERROR: ${result.content}` : result.content,
          tool_name: names.get(result.toolCallId) ?? ''
        })
      }
    }
  }
  return messages
}

export function buildOllamaBody(
  service: ServiceId,
  cfg: ModelConfig,
  system: string,
  turns: Turn[],
  tools: ToolSpec[]
): { body: Record<string, unknown>; effortKeys: string[] } {
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: ollamaMessages(service, system, turns),
    stream: true,
    think: true
  }
  if (tools.length) {
    body.tools = tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } }))
  }
  body.options = { num_ctx: contextTokensOf({ service: 'ollama', ...(cfg.contextTokens ? { contextTokens: cfg.contextTokens } : {}) }) }
  return { body, effortKeys: ['think'] }
}

export async function readOllamaReply(res: Response, service: ServiceId): Promise<ModelReply> {
  let content = ''
  let thinking = ''
  const calls: Record<string, unknown>[] = []
  let doneReason: string | undefined
  let usage: ModelReply['usage']
  let completed = false
  await readLines(res, service, (line) => {
    if (!line.trim()) return false
    const data = parseObject(line.trim())
    if (!data) return false
    if (data.error !== undefined) {
      const message = typeof data.error === 'string' ? data.error : undefined
      if (isContextOverflow(undefined, message)) throw new ContextError('ollama: context_length_exceeded')
      throw new ProviderError('ollama: stream_failed', { code: 'stream_failed' })
    }
    const message = isObject(data.message) ? data.message : {}
    if (typeof message.content === 'string') content += message.content
    if (typeof message.thinking === 'string') thinking += message.thinking
    if (Array.isArray(message.tool_calls)) for (const call of message.tool_calls) if (isObject(call)) calls.push(structuredClone(call))
    if (data.done === true) {
      completed = true
      doneReason = typeof data.done_reason === 'string' ? data.done_reason : undefined
      usage = { inputTokens: num(data.prompt_eval_count), outputTokens: num(data.eval_count) }
      return true
    }
    return false
  })
  if (!completed) throw new ProviderError(`${service}: stream ended before done`, { code: 'incomplete_stream', retryable: true })
  const assembled: Record<string, unknown> = { role: 'assistant', content }
  if (thinking) assembled.thinking = thinking
  if (calls.length) assembled.tool_calls = calls
  const toolCalls: ToolCall[] = calls.map((call, i) => {
    const fn = isObject(call.function) ? call.function : {}
    return {
      id: typeof call.id === 'string' && call.id ? call.id : `ollama_call_${i}`,
      name: typeof fn.name === 'string' ? fn.name : '',
      arguments: parseArguments(fn.arguments)
    }
  })
  const stop: ModelReply['stop'] = toolCalls.length ? 'tool' : doneReason === 'length' ? 'length' : 'end'
  return {
    turn: { role: 'assistant', content, toolCalls, opaque: makeOpaque(service, assembled) },
    stop,
    ...(usage ? { usage } : {})
  }
}
