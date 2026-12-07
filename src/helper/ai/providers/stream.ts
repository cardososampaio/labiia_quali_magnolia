/**
 * Reading streamed replies (server-sent events and Ollama's JSON lines) and
 * the small helpers every wire format shares.
 */
import type { ServiceId, Turn } from './types'
import { ProviderError } from './errors'

/** Reads the body line by line. `consume` returns true to stop early. */
export async function readLines(res: Response, service: ServiceId, consume: (line: string) => boolean | void): Promise<void> {
  if (!res.body) throw new ProviderError(`${service}: no stream`, { code: 'no_stream', retryable: true })
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  // The reader is released on every exit: early stop, error or end.
  try {
    for (;;) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) if (consume(line) === true) return
      if (done) break
    }
    if (buffer) consume(buffer)
  } finally {
    try { await reader.cancel() } catch { /* already closed */ }
  }
}

/** The JSON of a `data:` line, or undefined for other lines, `[DONE]` and
 *  unparsable data (a truncated stream is caught by the completion check). */
export function sseData(line: string): Record<string, unknown> | undefined {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return undefined
  const payload = trimmed.slice(5).trim()
  if (!payload || payload === '[DONE]') return undefined
  return parseObject(payload)
}

export function isDone(line: string): boolean {
  return line.trim() === 'data: [DONE]' || line.trim() === 'data:[DONE]'
}

export function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** Tool arguments arrive as a JSON string (or an object, in Ollama). Anything
 *  else becomes an empty object, which the tool then rejects. */
export function parseArguments(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string' && raw.trim()) return parseObject(raw) ?? {}
  return {}
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** What a service asked to get back, kept with the service it came from. */
export interface Opaque {
  service: ServiceId
  data: unknown
}

export function makeOpaque(service: ServiceId, data: unknown): Opaque {
  return { service, data }
}

/** The opaque data of an assistant turn, only when it came from this same
 *  service: another service would not understand it. */
export function ownOpaque(turn: Extract<Turn, { role: 'assistant' }>, service: ServiceId): unknown {
  const opaque = turn.opaque as Partial<Opaque> | undefined
  return opaque && opaque.service === service ? opaque.data : undefined
}

export function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
