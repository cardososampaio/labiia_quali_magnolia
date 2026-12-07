/**
 * OpenAI Responses API, for the ChatGPT sign-in and for an OpenAI key.
 *
 * Every request has `store: false` and `stream: true`, carries the system
 * prompt in `instructions` and resends the whole conversation in `input`
 * (never `previous_response_id`). A reply only counts once
 * `response.completed` arrives. Reasoning items come back encrypted
 * (`include: ["reasoning.encrypted_content"]`) and are replayed unchanged.
 */
import type { ModelConfig, ModelReply, ServiceId, ToolCall, ToolSpec, Turn } from './types'
import { AuthError, ContextError, LimitError, ProviderError, describe, isContextOverflow, safeCode } from './errors'
import { isObject, makeOpaque, num, ownOpaque, parseArguments, parseObject, readLines, sseData } from './stream'

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage'

type ErrorKind = 'auth' | 'limit' | 'provider'

/** The error codes OpenAI documents for using a ChatGPT plan in an app. */
const CHATGPT_ERRORS: Record<string, ErrorKind> = {
  subscription_sharing_user_not_eligible: 'provider',
  subscription_sharing_usage_limit_exceeded: 'limit',
  usage_limit_exceeded: 'limit',
  subscription_sharing_usage_unavailable: 'provider',
  subscription_sharing_user_unavailable: 'provider',
  subscription_sharing_route_not_supported: 'provider',
  subscription_sharing_invalid_user: 'auth',
  subscription_sharing_unsupported_capability: 'provider',
  chatpass_v2_scope_not_authorized: 'auth',
  chatpass_v2_invalid_authorization_context: 'auth'
}

/** The ChatGPT error for a code or status, or undefined when the generic
 *  handling applies. The usage limit never says when it resets. */
export function chatgptError(code: string | undefined, status: number | undefined): Error | undefined {
  const kind = code ? CHATGPT_ERRORS[code] : undefined
  const message = describe('chatgpt', status, code)
  if (kind === 'limit') return new LimitError(message, { manageUrl: CHATGPT_USAGE_URL })
  if (kind === 'auth') return new AuthError(message, code)
  if (kind === 'provider') return new ProviderError(message, { status, code })
  if (status === 401) return new AuthError(message, code ?? 'unauthorized')
  if (status === 429) return new LimitError(message, { manageUrl: CHATGPT_USAGE_URL })
  if (status === 403 || status === 404) return new ProviderError(message, { status, code })
  return undefined
}

/** Namespace that groups the program's tools for the ChatGPT plan. */
export const CHATGPT_TOOL_NAMESPACE = 'labiia_quali'

function functionTool(tool: ToolSpec): Record<string, unknown> {
  return { type: 'function', name: tool.name, description: tool.description, parameters: tool.parameters }
}

/**
 * The part of the request body that offers the tools on the ChatGPT plan.
 * The plan asks for tools grouped in a namespace (or sent as
 * `additional_tools`); this is the only place that knows the shape, so a
 * change to it touches nothing else.
 */
export function chatgptTools(tools: ToolSpec[]): Record<string, unknown> {
  if (!tools.length) return {}
  return {
    tools: [
      {
        type: 'namespace',
        name: CHATGPT_TOOL_NAMESPACE,
        description: 'Tools of the labiia_quali analysis workspace.',
        tools: tools.map(functionTool)
      }
    ]
  }
}

/** A tool name as the program knows it, without the namespace prefix. */
export function chatgptToolName(name: string): string {
  for (const sep of ['.', '__', '/']) {
    const prefix = CHATGPT_TOOL_NAMESPACE + sep
    if (name.startsWith(prefix)) return name.slice(prefix.length)
  }
  return name
}

function responsesInput(service: ServiceId, turns: Turn[]): unknown[] {
  const input: unknown[] = []
  for (const turn of turns) {
    if (turn.role === 'user') {
      input.push({ role: 'user', content: turn.content })
    } else if (turn.role === 'assistant') {
      const own = ownOpaque(turn, service)
      if (Array.isArray(own)) {
        input.push(...own)
        continue
      }
      if (turn.content) input.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: turn.content }] })
      for (const call of turn.toolCalls) {
        input.push({ type: 'function_call', call_id: call.id, name: call.name, arguments: JSON.stringify(call.arguments) })
      }
    } else {
      for (const result of turn.results) {
        input.push({
          type: 'function_call_output',
          call_id: result.toolCallId,
          output: result.isError ? `ERROR: ${result.content}` : result.content
        })
      }
    }
  }
  return input
}

/** Body of POST /v1/responses. Never temperature, top_p, max_output_tokens,
 *  metadata, user, truncation or previous_response_id. */
export function buildResponsesBody(
  service: ServiceId,
  cfg: ModelConfig,
  system: string,
  turns: Turn[],
  tools: ToolSpec[]
): { body: Record<string, unknown>; effortKeys: string[] } {
  const body: Record<string, unknown> = {
    model: cfg.model,
    input: responsesInput(service, turns),
    store: false,
    stream: true,
    include: ['reasoning.encrypted_content'],
    reasoning: { effort: cfg.effort }
  }
  if (system) body.instructions = system
  Object.assign(body, service === 'chatgpt' ? chatgptTools(tools) : tools.length ? { tools: tools.map(functionTool) } : {})
  return { body, effortKeys: ['reasoning'] }
}

function streamFailure(service: ServiceId, data: Record<string, unknown>): Error {
  const response = isObject(data.response) ? data.response : undefined
  const nested = (isObject(response?.error) ? response?.error : undefined) ?? (isObject(data.error) ? data.error : undefined) ?? data
  const code = safeCode(nested.code) ?? (nested !== data ? safeCode(nested.type) : undefined)
  const message = typeof nested.message === 'string' ? nested.message : undefined
  if (isContextOverflow(code, message)) return new ContextError(describe(service, undefined, code ?? 'context_length_exceeded'))
  if (service === 'chatgpt') {
    const mapped = chatgptError(code, undefined)
    if (mapped) return mapped
  }
  if (code === 'insufficient_quota' || code === 'rate_limit_exceeded') return new LimitError(describe(service, undefined, code))
  const retryable = code === undefined || code === 'server_error' || code === 'overloaded'
  return new ProviderError(describe(service, undefined, code ?? 'stream_failed'), { code, retryable })
}

/** Reads a streamed Responses reply into one assistant turn. */
export async function readResponsesReply(res: Response, service: ServiceId): Promise<ModelReply> {
  const items: unknown[] = []
  let final: Record<string, unknown> | undefined
  let incomplete: Record<string, unknown> | undefined
  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    final = parseObject(await res.text())
    if (!final) throw new ProviderError(`${service}: malformed reply`, { code: 'bad_reply', retryable: true })
    if (final.status === 'incomplete') incomplete = final
  } else {
    await readLines(res, service, (line) => {
      const data = sseData(line)
      if (!data) return false
      switch (data.type) {
        case 'response.output_item.done':
          if (data.item !== undefined) items.push(data.item)
          return false
        case 'response.completed':
          final = isObject(data.response) ? data.response : {}
          return true
        case 'response.incomplete':
          incomplete = isObject(data.response) ? data.response : {}
          final = incomplete
          return true
        case 'response.failed':
        case 'error':
          throw streamFailure(service, data)
        default:
          return false
      }
    })
  }
  if (!final) {
    throw new ProviderError(`${service}: stream ended before response.completed`, { code: 'incomplete_stream', retryable: true })
  }
  const output = items.length ? items : Array.isArray(final.output) ? final.output : []
  let text = ''
  let refused = false
  const toolCalls: ToolCall[] = []
  for (const raw of output) {
    if (!isObject(raw)) continue
    if (raw.type === 'message' && Array.isArray(raw.content)) {
      for (const part of raw.content) {
        if (!isObject(part)) continue
        if (part.type === 'output_text' && typeof part.text === 'string') text += part.text
        if (part.type === 'refusal') refused = true
      }
    } else if (raw.type === 'function_call') {
      toolCalls.push({
        id: typeof raw.call_id === 'string' ? raw.call_id : String(raw.id ?? `call_${toolCalls.length}`),
        name: typeof raw.name === 'string' ? chatgptToolName(raw.name) : '',
        arguments: parseArguments(raw.arguments)
      })
    }
  }
  let stop: ModelReply['stop'] = toolCalls.length ? 'tool' : 'end'
  if (refused) stop = 'refusal'
  else if (incomplete) {
    const details = isObject(incomplete.incomplete_details) ? incomplete.incomplete_details : {}
    stop = details.reason === 'content_filter' ? 'refusal' : 'length'
  }
  const usage = isObject(final.usage) ? { inputTokens: num(final.usage.input_tokens), outputTokens: num(final.usage.output_tokens) } : undefined
  return {
    turn: { role: 'assistant', content: text, toolCalls, opaque: makeOpaque(service, output) },
    stop,
    ...(usage ? { usage } : {})
  }
}
