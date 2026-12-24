/**
 * One model answer to one message, with no tools: what the window asks for
 * outside an analysis run (a draft definition for a code that has none).
 *
 * The window sends the model, a system text and the message; the helper
 * fetches the key itself, as for every call, and returns only the answer's
 * text. Nothing here logs the message or the answer.
 */
import { agentDeps } from './agent'
import { isHosted } from './providers/hosted'
import { SERVICE_PRESETS } from './providers/presets'
import type { ModelConfig, ServiceId } from './providers/types'

/** Longest system text and message accepted (characters). */
export const COMPLETE_TEXT_MAX_SYSTEM = 20000
export const COMPLETE_TEXT_MAX_PROMPT = 60000
/** How long one answer may take. */
const COMPLETE_TEXT_TIMEOUT_MS = 180000

const EFFORTS: readonly string[] = ['max', 'xhigh', 'high', 'medium', 'low']

function modelOf(value: unknown): ModelConfig {
  const m = value as Record<string, unknown> | null
  if (!m || typeof m !== 'object') throw new Error('invalid-model')
  if (typeof m.service !== 'string' || !Object.hasOwn(SERVICE_PRESETS, m.service)) throw new Error('unknown-service')
  // One answer at once is not a step of an analysis, which is what an app does.
  if (isHosted(m.service as ServiceId)) throw new Error('unknown-service')
  if (typeof m.model !== 'string' || !m.model.trim()) throw new Error('invalid-model')
  const effort = typeof m.effort === 'string' && EFFORTS.includes(m.effort) ? (m.effort as ModelConfig['effort']) : 'xhigh'
  const cfg: ModelConfig = { service: m.service as ServiceId, model: m.model.trim(), effort }
  if (typeof m.contextTokens === 'number' && Number.isFinite(m.contextTokens) && m.contextTokens > 0) cfg.contextTokens = m.contextTokens
  return cfg
}

function textOf(params: Record<string, unknown>, name: string, max: number): string {
  const value = params[name]
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`invalid-${name}`)
  return value
}

export async function completeText(params: unknown): Promise<{ text: string }> {
  const p = (params ?? {}) as Record<string, unknown>
  const model = modelOf(p.model)
  const system = textOf(p, 'system', COMPLETE_TEXT_MAX_SYSTEM)
  const prompt = textOf(p, 'prompt', COMPLETE_TEXT_MAX_PROMPT)
  const reply = await agentDeps.complete(model, system, [{ role: 'user', content: prompt }], [], {
    sessionId: `labiia-texto-${Date.now().toString(36)}`,
    signal: AbortSignal.timeout(COMPLETE_TEXT_TIMEOUT_MS)
  })
  return { text: reply.turn.content.trim() }
}
