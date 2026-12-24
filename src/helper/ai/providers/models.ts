/**
 * The models each service offers, and a connection test.
 *
 * Each key only goes to the fixed address of its service (Ollama, which has
 * no key, uses the address in the settings). Errors carry only the service,
 * the HTTP status and the provider's code; the test returns an i18n key and
 * that short detail, never the key.
 */
import { callRust } from '../../protocol'
import { anthropicHeaders } from './anthropic'
import { complete } from './complete'
import { credential } from './credential'
import { readErrorInfo } from './error-info'
import { AuthError, LimitError, ProviderError, APP_ERROR_KEYS, describe, isProviderFailure, providerErrorKey, scrub } from './errors'
import { ollamaChatUrl } from './ollama'
import { GO_MODELS_URL, goGet, isGoEntitlementError } from './opencode-go'
import { SERVICE_PRESETS, isKeyDestination } from './presets'
import { isObject } from './stream'
import { CONNECTED_APP_CONTEXT_TOKENS } from '../budget'
import { appModels, checkSignIn } from '../hosted/apps'
import { CONNECTED_APP, isStarted } from './hosted'
import { noRedirect, refuseRedirect } from './no-redirect'
import type { ServiceId } from './types'

export interface ModelInfo {
  id: string
  label: string
  contextTokens?: number
}

const TIMEOUT_MS = 15000
/** Longest the model request of a connection test may take. */
export const TEST_REQUEST_TIMEOUT_MS = 60000
const OPENAI_MODELS_URL = 'https://api.openai.com/v1/models'

const MODELS_URL: Partial<Record<ServiceId, string>> = {
  chatgpt: OPENAI_MODELS_URL,
  openai: OPENAI_MODELS_URL,
  anthropic: 'https://api.anthropic.com/v1/models?limit=1000',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
  openrouter: 'https://openrouter.ai/api/v1/models',
  'opencode-go': GO_MODELS_URL
}

const positive = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined

function entries(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isObject) : []
}

function withContext(model: ModelInfo, tokens: number | undefined): ModelInfo {
  return tokens ? { ...model, contextTokens: tokens } : model
}

/** The ChatGPT plan lists `models` (slug, display_name, visibility); the
 *  public API lists `data` (id). Only models marked `list` are offered. */
function chatgptModels(data: Record<string, unknown>): ModelInfo[] {
  const out: ModelInfo[] = []
  for (const raw of entries(data.models)) {
    if (raw.visibility !== 'list' || typeof raw.slug !== 'string') continue
    const label = typeof raw.display_name === 'string' && raw.display_name ? raw.display_name : raw.slug
    out.push(withContext({ id: raw.slug, label }, positive(raw.context_window)))
  }
  if (!Array.isArray(data.models)) {
    for (const raw of entries(data.data)) if (typeof raw.id === 'string') out.push({ id: raw.id, label: raw.id })
  }
  return out
}

function parseModels(service: ServiceId, data: unknown): ModelInfo[] {
  const root = isObject(data) ? data : {}
  if (service === 'chatgpt') return chatgptModels(root)
  const out: ModelInfo[] = []
  for (const raw of entries(root.data)) {
    if (typeof raw.id !== 'string') continue
    const id = service === 'gemini' ? raw.id.replace(/^models\//, '') : raw.id
    const label =
      typeof raw.display_name === 'string' && raw.display_name
        ? raw.display_name
        : typeof raw.name === 'string' && raw.name
          ? raw.name
          : id
    const tokens = positive(raw.max_input_tokens) ?? positive(raw.context_length) ?? positive(raw.context_window)
    out.push(withContext({ id, label }, tokens))
  }
  return out
}

async function readJson(res: Response, service: ServiceId): Promise<unknown> {
  try {
    return await res.json()
  } catch {
    throw new ProviderError(`${service}: malformed reply`, { code: 'bad_reply' })
  }
}

/**
 * A local model's context, from `POST /api/show`: `model_info` holds it as
 * `<architecture>.context_length`. Unknown (no answer, no such field) is
 * `undefined`; the run then uses `OLLAMA_DEFAULT_CONTEXT_TOKENS`.
 */
async function ollamaContext(showUrl: string, model: string): Promise<number | undefined> {
  try {
    const res = await fetch(showUrl, noRedirect({
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    }))
    if (!res.ok) return undefined
    const data = await res.json()
    const info = isObject(data) && isObject(data.model_info) ? data.model_info : {}
    const arch = typeof info['general.architecture'] === 'string' ? info['general.architecture'] : undefined
    if (arch) {
      const tokens = positive(info[`${arch}.context_length`])
      if (tokens) return tokens
    }
    const key = Object.keys(info).find((k) => k.endsWith('.context_length'))
    return key ? positive(info[key]) : undefined
  } catch {
    return undefined
  }
}

async function ollamaModels(): Promise<ModelInfo[]> {
  const settings = await callRust<{ ollamaUrl?: unknown }>('ai.settings', {})
  const address = typeof settings?.ollamaUrl === 'string' ? settings.ollamaUrl : ''
  if (!address.trim()) throw new ProviderError('ollama: invalid address', { code: 'invalid_address' })
  const url = ollamaChatUrl(address).replace(/\/api\/chat$/, '/api/tags')
  let res: Response
  try {
    res = await fetch(url, noRedirect({ headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
  } catch {
    throw new ProviderError('ollama: network_error', { code: 'network_error' })
  }
  refuseRedirect('ollama', res)
  if (!res.ok) {
    const info = await readErrorInfo(res)
    throw new ProviderError(describe('ollama', res.status, info.code), { status: res.status, code: info.code })
  }
  const data = await readJson(res, 'ollama')
  const ids = entries(isObject(data) ? data.models : undefined).flatMap((raw) => {
    const id = typeof raw.name === 'string' ? raw.name : typeof raw.model === 'string' ? raw.model : undefined
    return id ? [id] : []
  })
  const showUrl = url.replace(/\/api\/tags$/, '/api/show')
  const contexts = await Promise.all(ids.map((id) => ollamaContext(showUrl, id)))
  return ids.map((id, i) => withContext({ id, label: id }, contexts[i]))
}

async function fetchModels(service: ServiceId, secret: string): Promise<ModelInfo[]> {
  const url = MODELS_URL[service]
  if (!url || !isKeyDestination(service, url)) {
    throw new ProviderError(`${service}: credential destination refused`, { code: 'destination_refused' })
  }
  if (service === 'opencode-go') return parseModels(service, await goGet(url, secret))
  const headers: Record<string, string> =
    service === 'anthropic'
      ? { ...anthropicHeaders(secret), accept: 'application/json' }
      : { authorization: `Bearer ${secret}`, accept: 'application/json' }
  let res: Response
  try {
    res = await fetch(url, noRedirect({ method: 'GET', headers, signal: AbortSignal.timeout(TIMEOUT_MS) }))
  } catch {
    throw new ProviderError(`${service}: network_error`, { code: 'network_error' })
  }
  refuseRedirect(service, res)
  if (!res.ok) {
    const info = await readErrorInfo(res)
    const message = describe(service, res.status, info.code)
    if (res.status === 401) throw new AuthError(message, info.code ?? 'unauthorized')
    if (res.status === 429) throw new LimitError(message)
    throw new ProviderError(message, { status: res.status, code: info.code })
  }
  return parseModels(service, await readJson(res, service))
}

/** Runs `work` with the service's credential and keeps the credential out of
 *  whatever it throws. */
async function guarded<T>(service: ServiceId, work: (secret: string) => Promise<T>): Promise<T> {
  let secret = ''
  try {
    if (service !== 'ollama') secret = await credential(service)
    return await work(secret)
  } catch (err) {
    if (isProviderFailure(err)) {
      err.message = scrub(err.message, [secret])
      err.stack = `${err.name}: ${err.message}`
      throw err
    }
    throw new ProviderError(`${service}: unexpected ${err instanceof Error ? err.name : 'error'}`, { code: 'unexpected' })
  }
}

export async function listModels(service: ServiceId): Promise<ModelInfo[]> {
  if (!SERVICE_PRESETS[service]) throw new ProviderError('unknown service', { code: 'unknown_service' })
  if (service === CONNECTED_APP) return [CONNECTED_APP_MODEL]
  if (isStarted(service)) return appModels(service)
  return guarded(service, (secret) => (service === 'ollama' ? ollamaModels() : fetchModels(service, secret)))
}

/** The app's own model, chosen there: the program does not know its name. */
const CONNECTED_APP_MODEL: ModelInfo = { id: CONNECTED_APP, label: CONNECTED_APP, contextTokens: CONNECTED_APP_CONTEXT_TOKENS }

export interface ConnectionResult {
  ok: boolean
  /** An i18n key under `labiia.ai.connection.*`. */
  messageKey?: string
  /** Service, HTTP status and provider code only. */
  detail?: string
}

function failure(service: ServiceId, err: unknown): ConnectionResult {
  const detail = err instanceof Error ? err.message : undefined
  const result = (messageKey: string): ConnectionResult => ({ ok: false, messageKey, detail })
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) return result('labiia.ai.connection.unreachable')
  if (isGoEntitlementError(err)) return result('labiia.ai.connection.noGoSubscription')
  if (err instanceof AuthError) {
    if (err.code === 'app_not_found' || err.code === 'app_sign_in') return result(APP_ERROR_KEYS[err.code])
    if (service === 'chatgpt') return result('labiia.ai.connection.signInAgain')
    return result(err.code === 'missing_credential' ? 'labiia.ai.connection.noKey' : 'labiia.ai.connection.invalidKey')
  }
  if (err instanceof LimitError) return result('labiia.ai.connection.limitReached')
  const keyed = providerErrorKey(err)
  if (keyed) return result(keyed)
  if (err instanceof ProviderError) {
    if (err.code === 'network_error' || err.code === 'invalid_address') return result('labiia.ai.connection.unreachable')
    if (err.status === 404 || err.code === 'model_not_found') return result('labiia.ai.connection.modelNotFound')
  }
  return result('labiia.ai.connection.failed')
}

/**
 * Lists the models; with `model`, also sends a minimal request to it. Every
 * failure comes back as `{ ok: false, messageKey, detail }`.
 */
export async function testConnection(service: ServiceId, model?: string): Promise<ConnectionResult> {
  try {
    if (isStarted(service)) {
      // Signed in is enough: a request would spend the person's plan.
      await checkSignIn(service)
      return { ok: true }
    }
    await listModels(service)
    if (model) {
      await complete({ service, model, effort: 'low' }, 'Reply with OK.', [{ role: 'user', content: 'Reply with: ok' }], [], {
        sessionId: `labiia-test-${Date.now().toString(36)}`,
        signal: AbortSignal.timeout(TEST_REQUEST_TIMEOUT_MS)
      })
    }
    return { ok: true }
  } catch (err) {
    return failure(service, err)
  }
}
