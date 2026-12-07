/**
 * Which AI services are connected, for the Conexões de IA window and for
 * the screens that pick a service and model.
 *
 * - A key service is connected when the vault has its key (never the key
 *   itself: only whether it is saved).
 * - ChatGPT is connected when it is signed in; the account is its name and
 *   e-mail.
 * - Ollama has no key: it counts as connected when a valid address is
 *   saved. Whether it answers there is checked only by the Ollama card's
 *   Test button, so a refresh never starts the helper or waits on the
 *   network (a far address can take seconds to fail).
 */
import { create } from 'zustand'
import type { ChatGptAccount } from './ai-bridge'
import type { ServiceId } from './types'

/** The order the services are offered in. */
export const AI_SERVICES: readonly ServiceId[] = ['chatgpt', 'openai', 'anthropic', 'gemini', 'openrouter', 'opencode-go', 'ollama']
/** The services that connect with an API key. */
export const KEY_SERVICES: readonly ServiceId[] = ['openai', 'anthropic', 'gemini', 'openrouter', 'opencode-go']
/** Services offered as experimental. */
export const EXPERIMENTAL_SERVICES: readonly ServiceId[] = ['opencode-go']

/** Service names are brand names, the same in every language. */
export const SERVICE_NAMES: Record<ServiceId, string> = {
  chatgpt: 'ChatGPT',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  'opencode-go': 'OpenCode Go',
  ollama: 'Ollama'
}

export interface AiServiceState {
  id: ServiceId
  connected: boolean
  account?: ChatGptAccount
  experimental: boolean
}

interface ConnectionsState {
  services: AiServiceState[]
  refresh: () => Promise<void>
}

const initial = (): AiServiceState[] =>
  AI_SERVICES.map((id) => ({ id, connected: false, experimental: EXPERIMENTAL_SERVICES.includes(id) }))

/** An address Ollama can be reached at: http:// or https:// only. */
export const isWebAddress = (url: string): boolean => /^https?:\/\/\S+$/i.test(url.trim())

export const useAiConnectionsStore = create<ConnectionsState>((set, get) => ({
  services: initial(),
  // Each part is read on its own: one that fails leaves its services
  // disconnected. Only the vault, the sign-in and the settings file are
  // read; nothing here calls a service.
  refresh: async () => {
    const ai = window.api.ai
    const [keys, account, settings] = await Promise.all([
      ai.keyStatus().catch(() => []),
      ai.chatgptStatus().catch(() => null),
      ai.settingsGet().catch(() => null)
    ])
    const saved = new Set(keys.filter((k) => k.saved).map((k) => k.service))
    set({
      services: get().services.map((s) => {
        if (s.id === 'ollama') return { ...s, connected: !!settings && isWebAddress(settings.ollamaUrl) }
        if (s.id === 'chatgpt') return account ? { ...s, connected: true, account } : { id: s.id, connected: false, experimental: s.experimental }
        return { ...s, connected: saved.has(s.id) }
      })
    })
  }
}))

/** The services and whether each is connected; `refresh()` reads them again. */
export function useAiConnections(): ConnectionsState {
  const services = useAiConnectionsStore((s) => s.services)
  const refresh = useAiConnectionsStore((s) => s.refresh)
  return { services, refresh }
}

// ── Opening the Conexões de IA window ─────────────────────────────────

export const useAiConnectionsDialog = create<{ open: boolean }>(() => ({ open: false }))

export function openAiConnections(): void {
  useAiConnectionsDialog.setState({ open: true })
}

export function closeAiConnections(): void {
  useAiConnectionsDialog.setState({ open: false })
}
