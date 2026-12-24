/**
 * Errors a model call can end with. Their messages carry only the service,
 * the HTTP status and the provider's error code: never a key, a token, a
 * header, a request or response body, or corpus text, because the helper's
 * log ends up in the diagnostics report.
 */

/** Longest message a provider error may carry. */
export const ERROR_MESSAGE_MAX = 160

/** The usage or rate limit was reached. ChatGPT never says when it resets. */
export class LimitError extends Error {
  resetsAt?: string
  manageUrl?: string
  constructor(message: string, extra: { resetsAt?: string; manageUrl?: string } = {}) {
    super(message)
    this.name = 'LimitError'
    if (extra.resetsAt) this.resetsAt = extra.resetsAt
    if (extra.manageUrl) this.manageUrl = extra.manageUrl
  }
}

/** The credential is missing, refused or no longer authorised. */
export class AuthError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.name = 'AuthError'
    if (code) this.code = code
  }
}

/** The conversation no longer fits in the model's context. */
export class ContextError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ContextError'
  }
}

/** Any other failure. `retryable` marks the ones worth sending again
 *  (server errors, a stream cut in the middle). */
export class ProviderError extends Error {
  status?: number
  code?: string
  retryable?: boolean
  constructor(message: string, extra: { status?: number; code?: string; retryable?: boolean } = {}) {
    super(message)
    this.name = 'ProviderError'
    if (extra.status !== undefined) this.status = extra.status
    if (extra.code) this.code = extra.code
    if (extra.retryable) this.retryable = true
  }
}

export function isProviderFailure(err: unknown): err is LimitError | AuthError | ContextError | ProviderError {
  return err instanceof LimitError || err instanceof AuthError || err instanceof ContextError || err instanceof ProviderError
}

/** A provider error code is kept only when it looks like a code; free text
 *  could repeat the prompt. */
export function safeCode(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(value) ? value : undefined
}

/** Replaces every secret by `***` and cuts the message to its maximum. */
export function scrub(message: string, secrets: (string | null | undefined)[]): string {
  let out = message
  for (const secret of secrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join('***')
  }
  return out.length > ERROR_MESSAGE_MAX ? out.slice(0, ERROR_MESSAGE_MAX) : out
}

/** "service: HTTP 400 code" */
/** Failures with a message of their own on screen (i18n keys), by the code
 *  `complete` gives them: OpenCode Go's chat path not answering (the service
 *  is experimental), a local model refusing a request with tools, and a
 *  service answering with a redirect, never followed (no-redirect.ts). */
const KEYED_CODES: Record<string, string> = {
  go_path_not_found: 'labiia.ai.connection.goPathMissing',
  tools_refused: 'labiia.ai.connection.ollamaNoTools',
  redirect_refused: 'labiia.ai.connection.redirectRefused',
  app_failed: 'labiia.ai.connection.appFailed',
  app_stopped_early: 'labiia.ai.connection.appFailed'
}

/** An AI app the program starts that is not installed, or not signed in. */
export const APP_ERROR_KEYS = {
  app_not_found: 'labiia.ai.connection.appNotFound',
  app_sign_in: 'labiia.ai.connection.appSignIn'
} as const

/** The i18n key of a failure that has one, else `undefined`. */
export function providerErrorKey(err: unknown): string | undefined {
  return err instanceof ProviderError && err.code ? KEYED_CODES[err.code] : undefined
}

export function describe(service: string, status: number | undefined, code: string | undefined): string {
  return [`${service}:`, status !== undefined ? `HTTP ${status}` : '', code ?? ''].filter(Boolean).join(' ')
}

const CONTEXT_CODES = new Set(['context_length_exceeded', 'request_too_large', 'string_above_max_length'])
const CONTEXT_TEXT =
  /context[_ ]length|context window|maximum context|prompt is too long|too many tokens|exceeds the maximum number of tokens|input token count|reduce the length/i

/** Whether a provider error means the conversation is too long. The message
 *  is only looked at, never kept. */
export function isContextOverflow(code: string | undefined, message: string | undefined): boolean {
  return (code !== undefined && CONTEXT_CODES.has(code)) || (message !== undefined && CONTEXT_TEXT.test(message))
}
