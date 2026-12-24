/**
 * "Conexões de IA": the services the automatic AI analyses can use.
 *
 * - ChatGPT signs in with the researcher's plan, following OpenAI's rules
 *   for Sign in with ChatGPT: the button keeps OpenAI's English label and
 *   its `data-oai-siwc-button` mark, the first sign-in shows OpenAI's
 *   welcome once, and a connected card names the account and links to the
 *   plan's usage page.
 * - Key services: a key goes to the system vault and the field is cleared.
 *   A saved key is never read back or shown; the card says "Key saved".
 * - OpenCode Go is experimental and its card says why, with the plan's usage.
 * - Claude Code and Antigravity are found on the computer; each signs in in
 *   its own program, and Test only checks that.
 * - Ollama has no key, only an address (http:// or https://).
 */
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDateTime, formatPercent, t } from '../../i18n'
import type { ChatGptAccount, ConnectionResult, GoUsage, GoUsageWindow } from './ai-bridge'
import {
  KEY_SERVICES,
  STARTED_APPS,
  isWebAddress,
  SERVICE_NAMES,
  closeAiConnections,
  useAiConnections,
  useAiConnectionsDialog
} from './ai-connections-store'
import type { ServiceId } from './types'
import { useDocumentStore } from '../../stores/document-store'
import { AI_REVIEW_TAB_ID } from '../../utils/tab-ids'
import './ai-connections.css'

/** OpenAI's page where a ChatGPT plan's usage is managed. */
export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage'

/** The message of a failed command: the backend's own text (already in the
 *  interface language), else `fallback`. */
function errorText(e: unknown, fallback: string): string {
  if (typeof e === 'string' && e) return e
  if (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message
  return fallback
}

/** What a failed save of the Ollama address says: always one of the
 *  window's own texts, never the program's error as it came. */
export function ollamaSaveError(e: unknown): string {
  const code = typeof e === 'string' ? e : e && typeof e === 'object' ? String((e as { message?: unknown }).message ?? '') : ''
  if (code === 'invalid-url') return t('labiia.ai.connections.ollamaInvalid')
  if (code === 'settings-unreadable') return t('labiia.ai.connections.settingsUnreadable')
  return t('labiia.ai.connections.ollamaSaveFailed')
}

export function AiConnectionsDialog() {
  const open = useAiConnectionsDialog((s) => s.open)
  if (!open) return null
  return <AiConnectionsWindow />
}

function AiConnectionsWindow() {
  const { t } = useTranslation()
  const { services, refresh } = useAiConnections()
  const [ollamaUrl, setOllamaUrl] = useState<string | null>(null)

  useEffect(() => {
    void refresh()
    window.api.ai.settingsGet().then((s) => setOllamaUrl(s.ollamaUrl), () => setOllamaUrl(''))
  }, [refresh])

  const connected = (id: ServiceId): boolean => services.find((s) => s.id === id)?.connected ?? false
  const account = services.find((s) => s.id === 'chatgpt')?.account

  return (
    <div className="modal-overlay" onClick={closeAiConnections}>
      <div
        className="modal labiia-ai-connections"
        role="dialog"
        aria-label={t('labiia.ai.connections.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') closeAiConnections() }}
      >
        <h2>{t('labiia.ai.connections.title')}</h2>
        <p className="labiia-ai-intro">{t('labiia.ai.connections.intro')}</p>
        <div className="labiia-ai-cards">
          <ChatGptCard account={account} onChange={refresh} />
          {KEY_SERVICES.map((id) => (
            <KeyCard key={id} service={id} saved={connected(id)} onChange={refresh} />
          ))}
          {ollamaUrl !== null && <OllamaCard initialUrl={ollamaUrl} connected={connected('ollama')} onChange={refresh} />}
          {STARTED_APPS.map((id) => (
            <AppCard key={id} service={id} found={connected(id)} onChange={refresh} />
          ))}
          <section className="labiia-ai-card" data-service="connected-app">
            <header>
              <h3>{SERVICE_NAMES['connected-app']}</h3>
              <span className="labiia-ai-experimental">{t('labiia.ai.connections.experimental')}</span>
              <span className={`labiia-ai-status ${connected('connected-app') ? 'labiia-ai-status-on' : ''}`}>{t(connected('connected-app') ? 'labiia.ai.apps.on' : 'labiia.ai.apps.off')}</span>
            </header>
            <p>{t('labiia.ai.apps.connectedIntro')}</p>
            <div className="labiia-ai-row">
              <button onClick={() => { closeAiConnections(); useDocumentStore.getState().openToolTab(AI_REVIEW_TAB_ID) }}>{t('labiia.ai.apps.openAssistance')}</button>
            </div>
          </section>
        </div>
        <div className="modal-actions">
          <button onClick={closeAiConnections}>{t('labiia.ai.connections.close')}</button>
        </div>
      </div>
    </div>
  )
}

function StatusBadge({ connected }: { connected: boolean }) {
  const { t } = useTranslation()
  return (
    <span className={`labiia-ai-status ${connected ? 'labiia-ai-status-on' : ''}`}>
      {connected ? t('labiia.ai.connections.connected') : t('labiia.ai.connections.notConnected')}
    </span>
  )
}

/** "Testar": the outcome of a connection test, in words. */
function useConnectionTest(service: ServiceId) {
  const { t } = useTranslation()
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string; detail?: string } | null>(null)
  const run = async (): Promise<void> => {
    setTesting(true)
    setResult(null)
    try {
      const r: ConnectionResult = await window.api.ai.testConnection(service)
      setResult(r.ok
        ? { ok: true, text: t('labiia.ai.connections.testOk') }
        : { ok: false, text: t(r.messageKey ?? 'labiia.ai.connection.failed'), detail: r.detail })
    } catch {
      setResult({ ok: false, text: t('labiia.ai.connection.failed') })
    } finally {
      setTesting(false)
    }
  }
  const view = result && (
    <p className={result.ok ? 'labiia-ai-ok' : 'labiia-ai-error'} role="status">
      {result.text}
      {result.detail && <span className="labiia-ai-detail"> ({result.detail})</span>}
    </p>
  )
  return { testing, run, view, clear: () => setResult(null) }
}

// ── ChatGPT ───────────────────────────────────────────────────────────

function ChatGptCard({ account, onChange }: { account?: ChatGptAccount; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [welcome, setWelcome] = useState(false)
  const test = useConnectionTest('chatgpt')

  const signIn = async (): Promise<void> => {
    setBusy(true)
    setError('')
    test.clear()
    try {
      await window.api.ai.chatgptLogin()
      await onChange()
      const settings = await window.api.ai.settingsGet().catch(() => null)
      if (settings && !settings.chatgptWelcomeSeen) setWelcome(true)
    } catch (e) {
      setError(errorText(e, t('labiia.ai.connections.chatgptFailed')))
    } finally {
      setBusy(false)
    }
  }

  const signOut = async (): Promise<void> => {
    setBusy(true)
    setError('')
    test.clear()
    try {
      await window.api.ai.chatgptLogout()
    } catch (e) {
      setError(errorText(e, t('labiia.ai.connections.chatgptFailed')))
    } finally {
      await onChange()
      setBusy(false)
    }
  }

  const closeWelcome = (): void => {
    setWelcome(false)
    void window.api.ai.settingsSet({ chatgptWelcomeSeen: true }).catch(() => undefined)
  }

  return (
    <section className="labiia-ai-card" data-service="chatgpt">
      <header>
        <h3>{SERVICE_NAMES.chatgpt}</h3>
        <StatusBadge connected={!!account} />
      </header>
      {account ? (
        <>
          <p className="labiia-ai-account">
            {account.name && <strong>{account.name}</strong>}
            {account.name && ' · '}
            <span>{account.email}</span>
          </p>
          <p>
            {t('labiia.ai.connections.chatgptUsingPlan')}
            {' · '}
            <a href={CHATGPT_USAGE_URL} target="_blank" rel="noreferrer">{t('labiia.ai.connections.chatgptManageUsage')}</a>
          </p>
          <div className="labiia-ai-row">
            <button onClick={() => void test.run()} disabled={busy || test.testing}>
              {test.testing ? t('labiia.ai.connections.testing') : t('labiia.ai.connections.test')}
            </button>
            <button onClick={() => void signOut()} disabled={busy}>{t('labiia.ai.connections.chatgptSignOut')}</button>
          </div>
        </>
      ) : (
        <>
          <p>{t('labiia.ai.connections.chatgptIntro')}</p>
          <div className="labiia-ai-row">
            <button className="labiia-ai-siwc" data-oai-siwc-button="" onClick={() => void signIn()} disabled={busy}>
              {t('labiia.ai.connections.chatgptContinue')}
            </button>
            {busy && <span className="labiia-ai-muted">{t('labiia.ai.connections.chatgptWaiting')}</span>}
          </div>
        </>
      )}
      <p className="labiia-ai-note">{t('labiia.ai.connections.chatgptPlusNote')}</p>
      {test.view}
      {error && <p className="labiia-ai-error" role="alert">{error}</p>}
      {welcome && (
        <div className="modal-overlay" onClick={(e) => e.stopPropagation()}>
          {/* Shown until acknowledged: Escape stays here instead of closing the connections window. */}
          <div
            className="modal labiia-ai-welcome"
            role="dialog"
            aria-label={t('labiia.ai.connections.welcomeTitle')}
            onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() }}
          >
            <h2>{t('labiia.ai.connections.welcomeTitle')}</h2>
            <p>{t('labiia.ai.connections.welcomeBody')}</p>
            <div className="modal-actions">
              <button className="primary" autoFocus onClick={closeWelcome}>{t('labiia.ai.connections.welcomeOk')}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

// ── Services with an API key ──────────────────────────────────────────

function KeyCard({ service, saved, onChange }: { service: ServiceId; saved: boolean; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const test = useConnectionTest(service)
  const experimental = service === 'opencode-go'
  const name = SERVICE_NAMES[service]

  const save = async (): Promise<void> => {
    if (!value.trim()) return
    setBusy(true)
    setError('')
    test.clear()
    try {
      await window.api.ai.setKey(service, value)
      setValue('')
      await onChange()
    } catch {
      setError(t('labiia.ai.connections.keySaveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    setBusy(true)
    setError('')
    test.clear()
    try {
      await window.api.ai.deleteKey(service)
    } catch {
      setError(t('labiia.ai.connections.keyRemoveFailed'))
    } finally {
      await onChange()
      setBusy(false)
    }
  }

  return (
    <section className="labiia-ai-card" data-service={service}>
      <header>
        <h3>{name}</h3>
        {experimental && <span className="labiia-ai-experimental">{t('labiia.ai.connections.experimental')}</span>}
        <StatusBadge connected={saved} />
      </header>
      {experimental && <p className="labiia-ai-warning">{t('labiia.ai.connections.goWarning')}</p>}
      <p className="labiia-ai-muted" data-key-state={saved ? 'saved' : 'none'}>
        {saved ? t('labiia.ai.connections.keySaved') : t('labiia.ai.connections.keyNone')}
      </p>
      <form className="labiia-ai-row" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <input
          type="password"
          value={value}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('labiia.ai.connections.keyPlaceholder')}
          aria-label={t('labiia.ai.connections.keyLabel', { service: name })}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" disabled={busy || !value.trim()}>{t('labiia.ai.connections.save')}</button>
      </form>
      {saved && (
        <div className="labiia-ai-row">
          <button onClick={() => void test.run()} disabled={busy || test.testing}>
            {test.testing ? t('labiia.ai.connections.testing') : t('labiia.ai.connections.test')}
          </button>
          <button onClick={() => void remove()} disabled={busy}>{t('labiia.ai.connections.remove')}</button>
        </div>
      )}
      {test.view}
      {error && <p className="labiia-ai-error" role="alert">{error}</p>}
      {experimental && saved && <GoUsageBars />}
    </section>
  )
}

const GO_WINDOWS: { key: keyof GoUsage; label: string }[] = [
  { key: 'rolling', label: 'labiia.ai.connections.goRolling' },
  { key: 'weekly', label: 'labiia.ai.connections.goWeekly' },
  { key: 'monthly', label: 'labiia.ai.connections.goMonthly' }
]

function GoUsageBars() {
  const { t } = useTranslation()
  const [usage, setUsage] = useState<GoUsage | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback((): void => {
    setFailed(false)
    window.api.ai.goUsage().then(setUsage, () => setFailed(true))
  }, [])
  useEffect(load, [load])

  const bar = (label: string, w: GoUsageWindow) => {
    const percent = Math.max(0, Math.min(100, w.percent))
    return (
      <div key={label} className="labiia-ai-usage">
        <span className="labiia-ai-usage-label">{t(label)}</span>
        <div className="labiia-ai-usage-bar" role="progressbar" aria-label={t(label)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className={w.status === 'rate-limited' ? 'labiia-ai-usage-full' : undefined} style={{ width: `${percent}%` }} />
        </div>
        <span className="labiia-ai-usage-value">{formatPercent(percent, 0)}</span>
        {w.resetsAt && <span className="labiia-ai-muted">{t('labiia.ai.connections.goResets', { when: formatDateTime(w.resetsAt) })}</span>}
      </div>
    )
  }

  return (
    <div className="labiia-ai-usage-box">
      <div className="labiia-ai-row">
        <strong>{t('labiia.ai.connections.goUsageTitle')}</strong>
        <button onClick={load}>{t('labiia.ai.connections.goRefresh')}</button>
      </div>
      {failed && <p className="labiia-ai-error">{t('labiia.ai.connections.goUsageFailed')}</p>}
      {usage && GO_WINDOWS.map((w) => bar(w.label, usage[w.key]))}
    </div>
  )
}

// ── AI apps the program starts ────────────────────────────────────────

function AppCard({ service, found, onChange }: { service: (typeof STARTED_APPS)[number]; found: boolean; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const test = useConnectionTest(service)
  return (
    <section className="labiia-ai-card" data-service={service}>
      <header>
        <h3>{SERVICE_NAMES[service]}</h3>
        <span className="labiia-ai-experimental">{t('labiia.ai.connections.experimental')}</span>
        <span className={`labiia-ai-status ${found ? 'labiia-ai-status-on' : ''}`}>{t(found ? 'labiia.ai.apps.found' : 'labiia.ai.apps.notFound')}</span>
      </header>
      <p>{t(`labiia.ai.apps.note.${service}`)}</p>
      {!found && <p className="labiia-ai-muted">{t(`labiia.ai.apps.install.${service}`)}</p>}
      <div className="labiia-ai-row">
        {found ? (
          <button onClick={() => void test.run()} disabled={test.testing}>
            {test.testing ? t('labiia.ai.connections.testing') : t('labiia.ai.connections.test')}
          </button>
        ) : (
          <button onClick={() => void onChange()}>{t('labiia.mcp.checkAgain')}</button>
        )}
      </div>
      {test.view}
    </section>
  )
}

// ── Ollama ────────────────────────────────────────────────────────────

function OllamaCard({ initialUrl, connected, onChange }: { initialUrl: string; connected: boolean; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const [url, setUrl] = useState(initialUrl)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const test = useConnectionTest('ollama')

  const save = async (): Promise<void> => {
    test.clear()
    if (!isWebAddress(url)) {
      setMessage({ ok: false, text: t('labiia.ai.connections.ollamaInvalid') })
      return
    }
    try {
      const settings = await window.api.ai.settingsSet({ ollamaUrl: url.trim() })
      setUrl(settings.ollamaUrl)
      setMessage({ ok: true, text: t('labiia.ai.connections.ollamaSaved') })
      await onChange()
    } catch (e) {
      setMessage({ ok: false, text: ollamaSaveError(e) })
    }
  }

  return (
    <section className="labiia-ai-card" data-service="ollama">
      <header>
        <h3>{SERVICE_NAMES.ollama}</h3>
        <StatusBadge connected={connected} />
      </header>
      <p>{t('labiia.ai.connections.ollamaIntro')}</p>
      <form className="labiia-ai-row" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <input
          type="url"
          value={url}
          spellCheck={false}
          aria-label={t('labiia.ai.connections.ollamaAddress')}
          onChange={(e) => { setUrl(e.target.value); setMessage(null) }}
        />
        <button type="submit">{t('labiia.ai.connections.save')}</button>
        <button type="button" onClick={() => void test.run()} disabled={test.testing}>
          {test.testing ? t('labiia.ai.connections.testing') : t('labiia.ai.connections.test')}
        </button>
      </form>
      {message && <p className={message.ok ? 'labiia-ai-ok' : 'labiia-ai-error'} role="status">{message.text}</p>}
      {test.view}
    </section>
  )
}
