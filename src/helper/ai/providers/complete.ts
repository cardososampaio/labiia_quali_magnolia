/**
 * One model call with tools, for any service.
 *
 * The credential is asked of the app for each call (Rust keeps it in the
 * system vault and refreshes the ChatGPT token) and only sent to the fixed
 * endpoint of its service. Retries:
 * - effort refused (400/422, or `subscription_sharing_unsupported_capability`):
 *   `max` is lowered to `xhigh` first; then once more without the effort
 *   parameter, never the same body again;
 * - HTTP 429 with a key: wait `retry-after` (or 5, 15, 45 s), three times,
 *   then LimitError; on ChatGPT a 429 is the plan's usage limit, final at once;
 * - 5xx, network failure or a stream cut short: twice more, with a pause.
 * A service in which an AI app does the work (`hosted.ts`) makes no request:
 * the call waits as a step until the app hands in its answer.
 * Nothing here writes to the console.
 */
import { callRust } from '../../protocol'
import type { CompleteOptions, ModelConfig, ModelReply, ServiceId, ToolSpec, Turn } from './types'
import { presetFor, isKeyDestination, type ServicePreset } from './presets'
import {
  AuthError,
  ContextError,
  LimitError,
  ProviderError,
  describe,
  isContextOverflow,
  isProviderFailure,
  scrub
} from './errors'
import { credential } from './credential'
import { readErrorInfo, type ErrorInfo } from './error-info'
import { goHeaders, goRateLimit } from './opencode-go'
import { buildResponsesBody, chatgptError, readResponsesReply } from './responses'
import { buildChatBody, readChatReply } from './chat-completions'
import { ANTHROPIC_FALLBACK_MAX_TOKENS, anthropicHeaders, buildAnthropicBody, readAnthropicReply } from './anthropic'
import { buildOllamaBody, ollamaChatUrl, readOllamaReply } from './ollama'
import { noRedirect, refuseRedirect } from './no-redirect'
import { stepsHere } from '../hosted'

/** Pauses between retries; replaceable so tests do not wait. */
export const timing = {
  sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      const onAbort = (): void => {
        clearTimeout(timer)
        reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }
}

export const RATE_LIMIT_WAITS_MS = [5000, 15000, 45000]
export const TRANSIENT_WAITS_MS = [2000, 8000]
/** A rate limit that asks for a longer wait than this ends the call. */
const LONGEST_RATE_WAIT_MS = 120000

interface Wire {
  service: ServiceId
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
  effortKeys: string[]
  secret?: string
  sessionId: string
  read: (res: Response, service: ServiceId) => Promise<ModelReply>
}

async function ollamaAddress(): Promise<string> {
  const settings = await callRust<{ ollamaUrl?: unknown }>('ai.settings', {})
  const address = typeof settings?.ollamaUrl === 'string' ? settings.ollamaUrl : ''
  if (!address.trim()) throw new ProviderError('ollama: invalid address', { code: 'invalid_address' })
  return ollamaChatUrl(address)
}

async function prepare(
  cfg: ModelConfig,
  preset: ServicePreset,
  system: string,
  turns: Turn[],
  tools: ToolSpec[],
  sessionId: string,
  keep: (secret: string) => void
): Promise<Wire> {
  const service = cfg.service
  if (preset.format === 'ollama') {
    const url = await ollamaAddress()
    const { body, effortKeys } = buildOllamaBody(service, cfg, system, turns, tools)
    return { service, url, headers: { 'content-type': 'application/json' }, body, effortKeys, sessionId, read: readOllamaReply }
  }
  const url = preset.url as string
  const secret = await credential(service)
  keep(secret)
  if (preset.format === 'anthropic') {
    const { body, effortKeys } = buildAnthropicBody(service, cfg, system, turns, tools)
    return { service, url, headers: anthropicHeaders(secret), body, effortKeys, secret, sessionId, read: readAnthropicReply }
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${secret}`,
    'content-type': 'application/json',
    accept: 'text/event-stream'
  }
  if (service === 'opencode-go') Object.assign(headers, goHeaders(sessionId))
  if (preset.format === 'responses') {
    const { body, effortKeys } = buildResponsesBody(service, cfg, system, turns, tools)
    return { service, url, headers, body, effortKeys, secret, sessionId, read: readResponsesReply }
  }
  const { body, effortKeys } = buildChatBody(service, cfg, system, turns, tools)
  return { service, url, headers, body, effortKeys, secret, sessionId, read: readChatReply }
}

const EFFORT_PARAM = /reasoning|effort|thinking|output_config|think/i

function effortRefused(wire: Wire, body: Record<string, unknown>, status: number, info: ErrorInfo): boolean {
  if (!wire.effortKeys.some((key) => key in body)) return false
  const refused = status === 400 || status === 422 || info.code === 'subscription_sharing_unsupported_capability'
  if (!refused) return false
  // Only an effort parameter is worth dropping: the one the service names,
  // or, without a name, the one its message mentions (read for matching only).
  if (info.param !== undefined) return EFFORT_PARAM.test(info.param)
  // The ChatGPT plan's capability refusal is about reasoning when it names nothing.
  if (info.code === 'subscription_sharing_unsupported_capability') return true
  return info.message !== undefined && EFFORT_PARAM.test(info.message)
}

/** The body with effort `max` lowered to `xhigh`, or null when no effort
 *  parameter carries `max` (as a value, or as the `effort` of an object). */
function loweredFromMax(body: Record<string, unknown>, keys: string[]): Record<string, unknown> | null {
  const next = { ...body }
  let changed = false
  for (const key of keys) {
    const value = next[key]
    if (value === 'max') {
      next[key] = 'xhigh'
      changed = true
    } else if (value && typeof value === 'object' && (value as { effort?: unknown }).effort === 'max') {
      next[key] = { ...(value as object), effort: 'xhigh' }
      changed = true
    }
  }
  return changed ? next : null
}

/** An Anthropic model that takes fewer output tokens than asked says so in
 *  a 400 that names `max_tokens` (read for matching only). */
function maxTokensRefused(body: Record<string, unknown>, status: number, info: ErrorInfo): boolean {
  if (status !== 400 || typeof body.max_tokens !== 'number' || body.max_tokens <= ANTHROPIC_FALLBACK_MAX_TOKENS) return false
  return info.param === 'max_tokens' || (info.message !== undefined && /max_tokens/i.test(info.message))
}

/** Milliseconds asked by `retry-after-ms` or `retry-after` (seconds or a date). */
function retryAfterMs(res: Response): number | undefined {
  const ms = Number(res.headers.get('retry-after-ms'))
  if (Number.isFinite(ms) && ms > 0) return ms
  const raw = res.headers.get('retry-after')
  if (!raw) return undefined
  const seconds = Number(raw)
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
  const date = Date.parse(raw)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (err instanceof Error && err.name === 'AbortError')
}

async function exchange(wire: Wire, signal?: AbortSignal): Promise<ModelReply> {
  const { service } = wire
  if (wire.secret && !isKeyDestination(service, wire.url)) {
    throw new ProviderError(`${service}: credential destination refused`, { code: 'destination_refused' })
  }
  let body = wire.body
  let effortDropped = false
  let tokensLowered = false
  let rateRetries = 0
  let transientRetries = 0
  const transientPause = async (): Promise<boolean> => {
    if (transientRetries >= TRANSIENT_WAITS_MS.length) return false
    await timing.sleep(TRANSIENT_WAITS_MS[transientRetries++]!, signal)
    return true
  }
  for (;;) {
    let res: Response
    try {
      res = await fetch(wire.url, noRedirect({ method: 'POST', headers: wire.headers, body: JSON.stringify(body), signal }))
    } catch (err) {
      if (isAbort(err, signal)) throw err
      if (await transientPause()) continue
      throw new ProviderError(`${service}: network_error`, { code: 'network_error' })
    }
    refuseRedirect(service, res)
    if (!res.ok) {
      const status = res.status
      const info = await readErrorInfo(res)
      if (isContextOverflow(info.code, info.message) && status < 500) {
        throw new ContextError(describe(service, status, info.code ?? 'context_length_exceeded'))
      }
      // Before the effort: a refusal of max_tokens may mention thinking too.
      if (service === 'anthropic' && !tokensLowered && maxTokensRefused(body, status, info)) {
        body = { ...body, max_tokens: ANTHROPIC_FALLBACK_MAX_TOKENS }
        tokensLowered = true
        continue
      }
      // OpenCode Go answers 404 when its chat path is not there: not a missing model.
      if (service === 'opencode-go' && status === 404) {
        throw new ProviderError(describe(service, status, 'go_path_not_found'), { status, code: 'go_path_not_found' })
      }
      if (!effortDropped && effortRefused(wire, body, status, info)) {
        // Not every service has the top level: one that refuses it gets the
        // next one down before it gets no effort at all.
        const lowered = loweredFromMax(body, wire.effortKeys)
        if (lowered) {
          body = lowered
          continue
        }
        body = { ...body }
        for (const key of wire.effortKeys) delete body[key]
        effortDropped = true
        continue
      }
      if (status >= 500 && !info.code?.startsWith('subscription_sharing') && (await transientPause())) continue
      if (service === 'chatgpt') {
        const mapped = chatgptError(info.code, status)
        if (mapped) throw mapped
      }
      if (status === 401) throw new AuthError(describe(service, status, info.code), info.code ?? 'unauthorized')
      if (status === 429) {
        // On Go a 429 may be the plan's window running out: the usage
        // says when it comes back, and waiting inside a call is useless.
        if (service === 'opencode-go' && wire.secret) {
          const limit = await goRateLimit(wire.secret, signal, wire.sessionId)
          if (limit) throw limit
        }
        const wait = retryAfterMs(res)
        const resetsAt = wait !== undefined ? new Date(Date.now() + wait).toISOString() : undefined
        const final = info.code === 'insufficient_quota' || (wait !== undefined && wait > LONGEST_RATE_WAIT_MS)
        if (!final && rateRetries < RATE_LIMIT_WAITS_MS.length) {
          await timing.sleep(wait ?? RATE_LIMIT_WAITS_MS[rateRetries]!, signal)
          rateRetries++
          continue
        }
        throw new LimitError(describe(service, status, info.code ?? 'rate_limited'), { resetsAt })
      }
      // A local model without tool support refuses a request with tools with a 400.
      if (service === 'ollama' && status === 400 && Array.isArray(body.tools) && body.tools.length > 0) {
        throw new ProviderError(describe(service, status, 'tools_refused'), { status, code: 'tools_refused' })
      }
      throw new ProviderError(describe(service, status, info.code), { status, code: info.code })
    }
    try {
      return await wire.read(res, service)
    } catch (caught) {
      if (isAbort(caught, signal)) throw caught
      // A reply cut mid-stream (the connection dropped, the body ended early)
      // is worth asking again, like a network failure; its text is not kept.
      const err = isProviderFailure(caught) ? caught : new ProviderError(`${service}: stream_cut`, { code: 'stream_cut', retryable: true })
      if (err instanceof ProviderError && err.retryable && (await transientPause())) continue
      throw err
    }
  }
}

/** Sends the conversation and returns the model's next turn. */
export async function complete(
  cfg: ModelConfig,
  system: string,
  turns: Turn[],
  tools: ToolSpec[],
  opts: CompleteOptions
): Promise<ModelReply> {
  let secret: string | undefined
  try {
    const preset = presetFor(cfg.service)
    if (preset.format === 'hosted') {
      const steps = stepsHere()
      if (!steps) throw new ProviderError(`${cfg.service}: no_analysis`, { code: 'no_analysis' })
      return await steps.ask(cfg, system, turns, tools, opts)
    }
    if (preset.format !== 'ollama' && !preset.url) {
      throw new ProviderError(`${cfg.service} not configured`, { code: 'not_configured' })
    }
    const wire = await prepare(cfg, preset, system, turns, tools, opts.sessionId, (value) => {
      secret = value
    })
    return await exchange(wire, opts.signal)
  } catch (err) {
    if (isAbort(err, opts.signal)) throw err
    if (isProviderFailure(err)) {
      err.message = scrub(err.message, [secret])
      if ('code' in err && typeof err.code === 'string') err.code = scrub(err.code, [secret])
      // The stack repeats the original message; rebuild it from the clean one.
      err.stack = `${err.name}: ${err.message}`
      throw err
    }
    // Unexpected errors keep only their kind: their text could hold a body.
    throw new ProviderError(`${cfg.service}: unexpected ${err instanceof Error ? err.name : 'error'}`, { code: 'unexpected' })
  }
}
