// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { i18n, t } from '../../../src/renderer/i18n'
import { labiiaRibbonTabs, type RibbonActions } from '../../../src/renderer/labiia/ribbon-tabs'
import { AiConnectionsDialog, CHATGPT_USAGE_URL } from '../../../src/renderer/labiia/ai/AiConnectionsDialog'
import { closeAiConnections, openAiConnections } from '../../../src/renderer/labiia/ai/ai-connections-store'
import type { AiSettings, ChatGptAccount, GoUsage, KeyStatus } from '../../../src/renderer/labiia/ai/ai-bridge'

// The AI tab gathers the automatic analyses, their connections and results.
// The Conexões de IA window hands keys to the vault without ever showing
// them again, follows OpenAI's rules for the ChatGPT sign-in, marks
// OpenCode Go as experimental and accepts only web addresses for Ollama.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SECRET = 'sk-test-never-shown-0123456789'
const ACCOUNT: ChatGptAccount = { email: 'pesquisa@example.org', name: 'Pesquisadora' }

let keys: KeyStatus[]
let settings: AiSettings
let signedIn: boolean
/** The AI apps found on the computer. */
let apps = { 'claude-code': false, antigravity: false }
let ai: ReturnType<typeof makeAi>

function makeAi() {
  return {
    appFound: vi.fn(async () => apps),
    setKey: vi.fn(async (service: string, _key: string) => {
      keys = keys.map((k) => (k.service === service ? { ...k, saved: true } : k))
    }),
    deleteKey: vi.fn(async () => undefined),
    keyStatus: vi.fn(async () => keys),
    settingsGet: vi.fn(async () => settings),
    settingsSet: vi.fn(async (patch: Partial<AiSettings>) => (settings = { ...settings, ...patch })),
    chatgptLogin: vi.fn(async () => { signedIn = true; return ACCOUNT }),
    chatgptStatus: vi.fn(async () => (signedIn ? ACCOUNT : null)),
    chatgptLogout: vi.fn(async () => { signedIn = false }),
    listModels: vi.fn(async () => []),
    testConnection: vi.fn(async () => ({ ok: false, messageKey: 'labiia.ai.connection.unreachable' })),
    goUsage: vi.fn(async (): Promise<GoUsage> => ({
      rolling: { status: 'ok', percent: 40, resetsAt: '2026-12-06T18:00:00Z' },
      weekly: { status: 'ok', percent: 10, resetsAt: '2026-12-10T00:00:00Z' },
      monthly: { status: 'ok', percent: 5, resetsAt: '2027-01-01T00:00:00Z' }
    }))
  }
}

let root: Root
let host: HTMLDivElement

const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) })

async function open() {
  ai = makeAi()
  ;(window as unknown as { api: unknown }).api = { platform: 'win32', ai }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  openAiConnections()
  await act(async () => { root.render(createElement(AiConnectionsDialog)) })
  await flush()
}

const card = (service: string) => host.querySelector<HTMLElement>(`[data-service="${service}"]`)!
const buttonIn = (el: HTMLElement, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement

function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(button: HTMLButtonElement) {
  act(() => { button.click() })
  await flush()
}

beforeEach(() => {
  keys = ['chatgpt', 'openai', 'anthropic', 'gemini', 'openrouter', 'opencode-go'].map((service) => ({ service, saved: false }) as KeyStatus)
  settings = { ollamaUrl: 'http://127.0.0.1:11434', hostId: 'h', firstSendSeen: [], chatgptWelcomeSeen: false }
  signedIn = false
})

afterEach(() => {
  act(() => { closeAiConnections(); root?.unmount() })
  host?.remove()
  void i18n.changeLanguage('en')
})

describe('AI ribbon tab', () => {
  it('ribbon has the AI tab with its buttons and the Analyses tab no longer has AI review', () => {
    const noop = () => {}
    const actions = new Proxy({}, { get: (_t, key) => (key === 'panelVisible' ? () => false : key === 'lockedReason' || key === 'memosIcon' ? undefined : noop) }) as RibbonActions
    const tabs = labiiaRibbonTabs(actions)
    const ids = tabs.map((tab) => tab.id)
    expect(ids.indexOf('ai')).toBe(ids.indexOf('analyses') + 1)
    expect(ids.indexOf('lexical')).toBe(ids.indexOf('ai') + 1)
    const aiTab = tabs.find((tab) => tab.id === 'ai')!
    expect(aiTab.label).toBe(t('labiia.ai.tab'))
    expect(aiTab.groups.map((g) => g.label)).toEqual([
      t('labiia.ai.ribbon.groupRecordings'),
      t('labiia.ai.ribbon.groupAnalyses'),
      t('labiia.ai.ribbon.groupConnections'),
      t('labiia.ai.ribbon.groupResults')
    ])
    expect(aiTab.groups.flatMap((g) => g.buttons.map((b) => b.id))).toEqual(['ai-transcribe', 'ai-thematic', 'ai-content', 'ai-grounded', 'ai-discourse', 'ai-connections', 'ai-results', 'ai-review'])
    const analyses = tabs.find((tab) => tab.id === 'analyses')!
    expect(analyses.groups.flatMap((g) => g.buttons.map((b) => b.id))).not.toContain('ai-review')
    expect(analyses.groups.map((g) => g.label)).not.toContain(t('toolbar.groupAi'))
  })

  it('the AI review button keeps opening the AI Assistance Viewer', () => {
    const openAiReview = vi.fn()
    const actions = new Proxy({ openAiReview }, { get: (target, key) => (key === 'openAiReview' ? target.openAiReview : key === 'panelVisible' ? () => false : key === 'lockedReason' || key === 'memosIcon' ? undefined : () => {}) }) as unknown as RibbonActions
    const review = labiiaRibbonTabs(actions).find((tab) => tab.id === 'ai')!.groups.flatMap((g) => g.buttons).find((b) => b.id === 'ai-review')!
    review.onClick()
    expect(openAiReview).toHaveBeenCalledOnce()
  })
})

describe('AI connections window', () => {
  it('saving a key calls setKey and clears the field', async () => {
    await open()
    const openai = card('openai')
    const input = openai.querySelector<HTMLInputElement>('input[type="password"]')!
    type(input, SECRET)
    await click(buttonIn(openai, t('labiia.ai.connections.save')))
    expect(ai.setKey).toHaveBeenCalledWith('openai', SECRET)
    expect(input.value).toBe('')
    expect(card('openai').textContent).toContain(t('labiia.ai.connections.keySaved'))
  })

  it('a saved key is never rendered', async () => {
    await open()
    const openai = card('openai')
    type(openai.querySelector<HTMLInputElement>('input[type="password"]')!, SECRET)
    await click(buttonIn(openai, t('labiia.ai.connections.save')))
    expect(host.innerHTML).not.toContain(SECRET)
    expect([...host.querySelectorAll('input')].map((i) => i.value)).not.toContain(SECRET)
    expect(card('openai').textContent).toContain(t('labiia.ai.connections.keySaved'))
  })

  it('chatgpt card shows the account and the manage usage link when connected', async () => {
    signedIn = true
    await open()
    const chatgpt = card('chatgpt')
    expect(chatgpt.textContent).toContain(ACCOUNT.name!)
    expect(chatgpt.textContent).toContain(ACCOUNT.email)
    expect(chatgpt.textContent).toContain(t('labiia.ai.connections.chatgptUsingPlan'))
    const link = chatgpt.querySelector<HTMLAnchorElement>('a')!
    expect(link.textContent).toBe(t('labiia.ai.connections.chatgptManageUsage'))
    expect(link.getAttribute('href')).toBe(CHATGPT_USAGE_URL)
    expect(CHATGPT_USAGE_URL).toBe('https://chatgpt.com/settings/usage')
    expect(buttonIn(chatgpt, t('labiia.ai.connections.test'))).toBeTruthy()
    expect(buttonIn(chatgpt, t('labiia.ai.connections.chatgptSignOut'))).toBeTruthy()
    expect(chatgpt.textContent).toContain(t('labiia.ai.connections.chatgptPlusNote'))
  })

  it('chatgpt button keeps the English label in pt-BR', async () => {
    void i18n.changeLanguage('pt-BR')
    await open()
    const button = card('chatgpt').querySelector<HTMLButtonElement>('button[data-oai-siwc-button]')!
    expect(button.textContent).toBe('Continue with ChatGPT')
    expect(card('chatgpt').textContent).toContain('No plano Plus, o limite de 5 horas é dividido com os outros usos do ChatGPT.')
  })

  it('welcome shows once after the first sign-in', async () => {
    await open()
    const welcome = () => host.querySelector(`[role="dialog"][aria-label="${t('labiia.ai.connections.welcomeTitle')}"]`)
    await click(card('chatgpt').querySelector<HTMLButtonElement>('button[data-oai-siwc-button]')!)
    expect(ai.chatgptLogin).toHaveBeenCalledOnce()
    expect(welcome()).not.toBeNull()
    expect(welcome()!.textContent).toContain(t('labiia.ai.connections.welcomeBody'))
    await click(buttonIn(welcome() as HTMLElement, t('labiia.ai.connections.welcomeOk')))
    expect(ai.settingsSet).toHaveBeenCalledWith({ chatgptWelcomeSeen: true })
    expect(welcome()).toBeNull()

    await click(buttonIn(card('chatgpt'), t('labiia.ai.connections.chatgptSignOut')))
    await click(card('chatgpt').querySelector<HTMLButtonElement>('button[data-oai-siwc-button]')!)
    expect(ai.chatgptLogin).toHaveBeenCalledTimes(2)
    expect(welcome()).toBeNull()
  })

  it('a connection test of ollama that never answers does not keep a key save busy', async () => {
    await open()
    ai.testConnection.mockImplementation(() => new Promise(() => {}))
    const openai = card('openai')
    const input = openai.querySelector<HTMLInputElement>('input[type="password"]')!
    type(input, SECRET)
    await click(buttonIn(openai, t('labiia.ai.connections.save')))
    expect(ai.setKey).toHaveBeenCalledWith('openai', SECRET)
    expect(input.value).toBe('')
    expect(card('openai').textContent).toContain(t('labiia.ai.connections.keySaved'))
    expect(buttonIn(card('openai'), t('labiia.ai.connections.remove')).disabled).toBe(false)
    // Refreshing the connections never calls a service.
    expect(ai.testConnection).not.toHaveBeenCalled()
  })

  it('ollama counts as connected with a valid address, and only its Test button checks it once', async () => {
    await open()
    expect(card('ollama').textContent).toContain(t('labiia.ai.connections.connected'))
    expect(ai.testConnection).not.toHaveBeenCalled()
    await click(buttonIn(card('ollama'), t('labiia.ai.connections.test')))
    expect(ai.testConnection).toHaveBeenCalledOnce()
    expect(ai.testConnection).toHaveBeenCalledWith('ollama')
    expect(card('ollama').textContent).toContain(t('labiia.ai.connection.unreachable'))
  })

  it('escape on the welcome leaves the connections window open and the welcome shown', async () => {
    await open()
    await click(card('chatgpt').querySelector<HTMLButtonElement>('button[data-oai-siwc-button]')!)
    const welcome = host.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('labiia.ai.connections.welcomeTitle')}"]`)!
    act(() => { buttonIn(welcome, t('labiia.ai.connections.welcomeOk')).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(host.querySelector(`[aria-label="${t('labiia.ai.connections.title')}"]`)).not.toBeNull()
    expect(host.querySelector(`[aria-label="${t('labiia.ai.connections.welcomeTitle')}"]`)).not.toBeNull()
    expect(ai.settingsSet).not.toHaveBeenCalled()
  })

  it('opencode go card is marked experimental and warns about extra usage', async () => {
    keys = keys.map((k) => (k.service === 'opencode-go' ? { ...k, saved: true } : k))
    await open()
    const go = card('opencode-go')
    expect(go.querySelector('.labiia-ai-experimental')!.textContent).toBe(t('labiia.ai.connections.experimental'))
    expect(go.textContent).toContain('Extra Usage')
    expect(go.textContent).toContain(t('labiia.ai.connections.goWarning'))
    expect(ai.goUsage).toHaveBeenCalled()
    expect(go.querySelectorAll('[role="progressbar"]')).toHaveLength(3)
    for (const label of ['goRolling', 'goWeekly', 'goMonthly']) expect(go.textContent).toContain(t(`labiia.ai.connections.${label}`))
    // Only OpenCode Go is experimental.
    expect(card('openai').querySelector('.labiia-ai-experimental')).toBeNull()
  })

  it('ollama address rejects other schemes', async () => {
    await open()
    const ollama = card('ollama')
    const input = ollama.querySelector<HTMLInputElement>('input[type="url"]')!
    expect(input.value).toBe('http://127.0.0.1:11434')
    type(input, 'ftp://192.168.0.5:11434')
    await click(buttonIn(ollama, t('labiia.ai.connections.save')))
    expect(ai.settingsSet).not.toHaveBeenCalled()
    expect(ollama.textContent).toContain(t('labiia.ai.connections.ollamaInvalid'))

    type(input, 'http://192.168.0.5:11434')
    await click(buttonIn(ollama, t('labiia.ai.connections.save')))
    expect(ai.settingsSet).toHaveBeenCalledWith({ ollamaUrl: 'http://192.168.0.5:11434' })
  })

  it('a failed save of the ollama address shows only the window texts, never the error as it came', async () => {
    await open()
    const ollama = card('ollama')
    const input = ollama.querySelector<HTMLInputElement>('input[type="url"]')!
    const cases: [unknown, string][] = [
      ['invalid-url', t('labiia.ai.connections.ollamaInvalid')],
      ['settings-unreadable', t('labiia.ai.connections.settingsUnreadable')],
      [new Error('os error 5: C:\\Users\\pesquisa\\AppData\\ai\\config.json'), t('labiia.ai.connections.ollamaSaveFailed')]
    ]
    for (const [error, shown] of cases) {
      ai.settingsSet.mockRejectedValueOnce(error)
      type(input, 'http://192.168.0.5:11434')
      await click(buttonIn(ollama, t('labiia.ai.connections.save')))
      expect(ollama.textContent).toContain(shown)
      expect(ollama.textContent).not.toContain('os error')
      expect(ollama.textContent).not.toContain('settings-unreadable')
    }
  })
})
