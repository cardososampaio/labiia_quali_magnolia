/**
 * Where each service is reached and how it is spoken to. Each key is only
 * ever sent to the fixed endpoint of its own service; only Ollama, which
 * has no key, takes its address from the settings.
 */
import type { ServiceId } from './types'

export type WireFormat = 'responses' | 'chat' | 'anthropic' | 'ollama' | 'hosted'

export interface ServicePreset {
  id: ServiceId
  format: WireFormat
  /** Fixed endpoint. Null when it comes from the settings (Ollama). */
  url: string | null
  /** oauth: ChatGPT sign-in token; key: API key; none: no credential. */
  credential: 'oauth' | 'key' | 'none'
  experimental?: boolean
}

/** Root of the OpenCode Go service. */
export const GO_BASE = 'https://opencode.ai/inference/go'

export const SERVICE_PRESETS: Readonly<Record<ServiceId, ServicePreset>> = {
  chatgpt: { id: 'chatgpt', format: 'responses', url: 'https://api.openai.com/v1/responses', credential: 'oauth' },
  openai: { id: 'openai', format: 'responses', url: 'https://api.openai.com/v1/responses', credential: 'key' },
  anthropic: { id: 'anthropic', format: 'anthropic', url: 'https://api.anthropic.com/v1/messages', credential: 'key' },
  gemini: {
    id: 'gemini',
    format: 'chat',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    credential: 'key'
  },
  openrouter: { id: 'openrouter', format: 'chat', url: 'https://openrouter.ai/api/v1/chat/completions', credential: 'key' },
  // The chat path is deduced from the documented embeddings path: the
  // service says every text model also works through the other APIs.
  'opencode-go': { id: 'opencode-go', format: 'chat', url: `${GO_BASE}/openai/v1/chat/completions`, credential: 'key', experimental: true },
  ollama: { id: 'ollama', format: 'ollama', url: null, credential: 'none' },
  // An AI app does the steps, with its own sign-in (`hosted.ts`): the program
  // has no address and no credential for it.
  'claude-code': { id: 'claude-code', format: 'hosted', url: null, credential: 'none', experimental: true },
  antigravity: { id: 'antigravity', format: 'hosted', url: null, credential: 'none', experimental: true },
  'connected-app': { id: 'connected-app', format: 'hosted', url: null, credential: 'none', experimental: true }
}

export function presetFor(service: ServiceId): ServicePreset {
  const preset = SERVICE_PRESETS[service]
  if (!preset) throw new Error(`unknown-service`)
  return preset
}

/** A key may only travel to the origin of its own service's fixed endpoint. */
export function isKeyDestination(service: ServiceId, url: string): boolean {
  const fixed = SERVICE_PRESETS[service]?.url
  if (!fixed) return false
  try {
    return new URL(url).origin === new URL(fixed).origin
  } catch {
    return false
  }
}
