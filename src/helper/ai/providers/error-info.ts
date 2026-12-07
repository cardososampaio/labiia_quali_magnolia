/**
 * Reads the code, parameter and message of an error reply. The message is
 * only inspected, never kept or shown.
 */
import { safeCode } from './errors'
import { isObject, parseObject } from './stream'

export interface ErrorInfo {
  code?: string
  param?: string
  /** Only inspected (context overflow), never kept or shown. */
  message?: string
}

/** Code, parameter and message of an error reply, in any of the shapes the
 *  services use (`{error: {...}}`, `{detail: ...}`, a list, Ollama's string). */
export async function readErrorInfo(res: Response): Promise<ErrorInfo> {
  let text = ''
  try {
    text = (await res.text()).slice(0, 8000)
  } catch {
    return {}
  }
  let parsed: unknown = parseObject(text)
  if (!parsed) {
    try {
      const list = JSON.parse(text) as unknown
      if (Array.isArray(list)) parsed = list[0]
    } catch {
      /* not JSON */
    }
  }
  if (!isObject(parsed)) return {}
  const error = parsed.error
  const detail = parsed.detail
  const info: ErrorInfo = {}
  if (isObject(error)) {
    info.code = safeCode(error.code) ?? safeCode(error.status) ?? safeCode(error.type)
    info.param = typeof error.param === 'string' ? error.param : undefined
    info.message = typeof error.message === 'string' ? error.message : undefined
  } else if (typeof error === 'string') {
    info.message = error
  }
  if (isObject(detail)) {
    info.code ??= safeCode(detail.code)
    info.param ??= typeof detail.param === 'string' ? detail.param : undefined
    info.message ??= typeof detail.message === 'string' ? detail.message : undefined
  } else if (typeof detail === 'string') {
    info.code ??= safeCode(detail)
    info.message ??= detail
  }
  info.code ??= safeCode(parsed.code)
  // Some services (OpenCode Go's EntitlementError) name the error instead.
  if (isObject(error)) info.code ??= safeCode(error.name)
  // A top-level `type: "error"` (Anthropic's envelope) is not a code.
  info.code ??= safeCode(parsed.name) ?? (parsed.type === 'error' ? undefined : safeCode(parsed.type))
  info.message ??= typeof parsed.message === 'string' ? parsed.message : undefined
  return info
}
