/**
 * OpenCode Go: models, plan usage and the headers every request carries.
 *
 * Every request names the program in `User-Agent` and groups the calls of one
 * conversation with `x-opencode-session`. The key only goes to the fixed Go
 * address. When a chat call is answered with 429, the usage tells whether a
 * plan window ran out and when it comes back.
 */
import { randomUUID } from 'crypto'
import { paths } from '../../paths'
import { credential } from './credential'
import { readErrorInfo } from './error-info'
import { AuthError, LimitError, ProviderError, describe } from './errors'
import { GO_BASE } from './presets'
import { noRedirect, refuseRedirect } from './no-redirect'
import { isObject } from './stream'

export const GO_MODELS_URL = `${GO_BASE}/v1/models`
export const GO_USAGE_URL = `${GO_BASE}/v1/usage`
const GO_TIMEOUT_MS = 15000

export interface UsageWindow {
  status: 'ok' | 'rate-limited'
  percent: number
  resetsAt: string
}

export interface GoUsage {
  rolling: UsageWindow
  weekly: UsageWindow
  monthly: UsageWindow
}

/** `User-Agent` and `x-opencode-session` for every Go request: without a
 *  session id Go refuses the app. A call outside a conversation gets a fresh id. */
export function goHeaders(sessionId?: string): Record<string, string> {
  return { 'user-agent': `labiia_quali/${paths.appVersion}`, 'x-opencode-session': sessionId || randomUUID() }
}

/** A GET to Go with the key. A 401 is a refused key; a 403 EntitlementError
 *  means the account has no Go subscription. */
export async function goGet(url: string, secret: string, signal?: AbortSignal, sessionId?: string): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(
      url,
      noRedirect({
        method: 'GET',
        headers: { authorization: `Bearer ${secret}`, accept: 'application/json', ...goHeaders(sessionId) },
        signal: signal ?? AbortSignal.timeout(GO_TIMEOUT_MS)
      })
    )
  } catch (err) {
    if (signal?.aborted) throw err
    throw new ProviderError('opencode-go: network_error', { code: 'network_error' })
  }
  refuseRedirect('opencode-go', res)
  if (!res.ok) {
    const info = await readErrorInfo(res)
    const message = describe('opencode-go', res.status, info.code)
    if (res.status === 401) throw new AuthError(message, info.code ?? 'unauthorized')
    throw new ProviderError(message, { status: res.status, code: info.code })
  }
  try {
    return await res.json()
  } catch {
    throw new ProviderError('opencode-go: malformed reply', { code: 'bad_reply' })
  }
}

/** Whether the error is the one Go sends when the account has no subscription. */
export function isGoEntitlementError(err: unknown): boolean {
  return err instanceof ProviderError && err.status === 403 && err.code === 'EntitlementError'
}

function readWindow(raw: unknown): UsageWindow {
  const w = isObject(raw) ? raw : {}
  const percent = Number(w.percent ?? w.usagePercent)
  const resets = w.resetsAt ?? w.resetAt ?? w.resets_at
  return {
    status: w.status === 'rate-limited' ? 'rate-limited' : 'ok',
    percent: Number.isFinite(percent) ? percent : 0,
    resetsAt: typeof resets === 'string' ? resets : ''
  }
}

function readUsage(data: unknown): GoUsage {
  const root = isObject(data) ? data : {}
  const body = isObject(root.usage) ? root.usage : root
  return { rolling: readWindow(body.rolling), weekly: readWindow(body.weekly), monthly: readWindow(body.monthly) }
}

async function fetchUsage(secret: string, signal?: AbortSignal, sessionId?: string): Promise<GoUsage> {
  return readUsage(await goGet(GO_USAGE_URL, secret, signal, sessionId))
}

/** Plan usage of the three windows. */
export async function goUsage(sessionId?: string): Promise<GoUsage> {
  return fetchUsage(await credential('opencode-go'), undefined, sessionId)
}

/**
 * The LimitError for a 429 on a chat call, when a plan window is out of
 * quota: it carries the latest `resetsAt` of the exhausted windows. Without
 * an exhausted window (or when the usage cannot be read) it is undefined and
 * the ordinary rate-limit handling applies.
 */
export async function goRateLimit(secret: string, signal?: AbortSignal, sessionId?: string): Promise<LimitError | undefined> {
  let usage: GoUsage
  try {
    usage = await fetchUsage(secret, signal, sessionId)
  } catch (err) {
    if (signal?.aborted) throw err
    return undefined
  }
  const out = [usage.rolling, usage.weekly, usage.monthly].filter((w) => w.status === 'rate-limited')
  if (!out.length) return undefined
  let latestMs = -Infinity
  for (const w of out) {
    const ms = Date.parse(w.resetsAt)
    if (Number.isFinite(ms) && ms > latestMs) latestMs = ms
  }
  return new LimitError(
    describe('opencode-go', 429, 'plan_limit'),
    Number.isFinite(latestMs) ? { resetsAt: new Date(latestMs).toISOString() } : {}
  )
}
