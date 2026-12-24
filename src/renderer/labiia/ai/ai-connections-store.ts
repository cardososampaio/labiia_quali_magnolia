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
 * - Claude Code and Antigravity count as connected when they are installed:
 *   their sign-in is their own, and only the Test button looks at it.
 * - "Aplicativo de IA conectado" is offered while the program lets AI apps
 *   use it (AI Assistance tab).
 */
import { create } from 'zustand'
import type { ChatGptAccount } from './ai-bridge'
import { t } from '../../i18n'
import { usePreferencesStore } from '../../stores/preferences-store'
import type { HostedService, ServiceId } from './types'

/** The order the services are offered in. */
export const AI_SERVICES: readonly ServiceId[] = ['chatgpt', 'openai', 'anthropic', 'gemini', 'openrouter', 'opencode-go', 'ollama', 'claude-code', 'antigravity', 'connected-app']
/** The AI apps the program starts itself. */
export const STARTED_APPS = ['claude-code', 'antigravity'] as const satisfies readonly HostedService[]
/** Whether an AI app does the steps: only whole analyses, never a single answer. */
export const isHosted = (id: ServiceId): id is HostedService => id === 'connected-app' || (STARTED_APPS as readonly ServiceId[]).includes(id)
/** The services that connect with an API key. */
export const KEY_SERVICES: readonly ServiceId[] = ['openai', 'anthropic', 'gemini', 'openrouter', 'opencode-go']
/** Services offered as experimental. */
export const EXPERIMENTAL_SERVICES: readonly ServiceId[] = ['opencode-go', 'claude-code', 'antigravity', 'connected-app']

/** Service names are brand names, the same in every language; the app the
 *  researcher works in has none, so it is described. */
export const SERVICE_NAMES: Record<ServiceId, string> = {
  chatgpt: 'ChatGPT',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  'opencode-go': 'OpenCode Go',
  ollama: 'Ollama',
  'claude-code': 'Claude Code',
  antigravity: 'Antigravity',
  get 'connected-app'() {
    return t('labiia.ai.apps.connectedApp')
  }
}

/** The service and model of an analysis, as people read them. The model of a
 *  connected app is chosen there, so the program does not know it. */
export function serviceAndModel(service: string | null | undefined, model: string | null | undefined): string {
  const name = Object.hasOwn(SERVICE_NAMES, service ?? '') ? SERVICE_NAMES[service as ServiceId] : service
  return [name, service === 'connected-app' ? '' : model].filter(Boolean).join(' · ')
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
    const [keys, account, settings, apps] = await Promise.all([
      ai.keyStatus().catch(() => []),
      ai.chatgptStatus().catch(() => null),
      ai.settingsGet().catch(() => null),
      ai.appFound().catch(() => null)
    ])
    const saved = new Set(keys.filter((k) => k.saved).map((k) => k.service))
    set({
      services: get().services.map((s) => {
        if (s.id === 'ollama') return { ...s, connected: !!settings && isWebAddress(settings.ollamaUrl) }
        if (s.id === 'chatgpt') return account ? { ...s, connected: true, account } : { id: s.id, connected: false, experimental: s.experimental }
        if (s.id === 'claude-code' || s.id === 'antigravity') return { ...s, connected: !!apps?.[s.id] }
        if (s.id === 'connected-app') return { ...s, connected: usePreferencesStore.getState().aiAppsEnabled }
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
