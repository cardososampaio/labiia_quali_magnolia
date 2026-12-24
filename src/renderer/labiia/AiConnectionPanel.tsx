/**
 * The top of the AI Assistance tab: everything needed for an AI app on this
 * computer to use labiia_quali, in the order it is done — connect the app,
 * then let it use this project. Connecting writes labiia_quali into the
 * app's settings and turns AI apps on in one click; the project is a
 * separate choice, since it is what lets research data leave the program.
 *
 * The apps' box opens and closes by its title. Until the person chooses, it
 * is open only while no app is connected: after that, what matters each time
 * is the project's permission, which must be in sight without scrolling.
 *
 * Once an app may use the project the panel folds into one line, to leave
 * the tab to the suggestions waiting for review. Nothing here shows the
 * connection's token, another app's settings or any project content.
 */
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'
import { useAiStore } from '../stores/ai-store'
import { usePreferencesStore } from '../stores/preferences-store'
import { Icon, faChevronDown, faChevronRight } from '../components/Icon'
import { AI_APPS, COMMANDS, OUTCOMES, appRow, steps, type AiApp, type Mark, type McpStatus } from './mcp-status'

const SYMBOL: Record<Mark, string> = { ok: '✓', problem: '✗', pending: '…' }
const COLOR: Record<Mark, string> = { ok: 'var(--success)', problem: 'var(--danger)', pending: 'var(--text-muted)' }
/** A result's or a problem's message in its colour, mixed with the theme's
 *  text colour so it reads at 4.5:1 (WCAG AA) on the card in every theme. */
const messageColor = (ok: boolean): string => `color-mix(in srgb, ${ok ? 'var(--success)' : 'var(--danger)'} 50%, var(--text-primary))`
/** Read by screen readers, not shown: the mark's meaning, which the symbol only shows by its look. */
const HIDDEN: React.CSSProperties = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }
const card: React.CSSProperties = { padding: '12px 14px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)' }
const title: React.CSSProperties = { margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }
const note: React.CSSProperties = { margin: '6px 0 0', fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }

function MarkSign({ mark }: { mark: Mark }) {
  const { t } = useTranslation()
  return (
    <>
      <span aria-hidden style={{ color: COLOR[mark], width: 12, flexShrink: 0 }}>{SYMBOL[mark]}</span>
      <span style={HIDDEN}>{t(`labiia.mcp.mark.${mark}`)} </span>
    </>
  )
}

const OPEN_KEY = 'labiia.ai.appsOpen'
/** The person's choice, kept on this computer; null before the first one. */
function savedOpen(): boolean | null {
  try { const v = localStorage.getItem(OPEN_KEY); return v === null ? null : v === '1' } catch { return null }
}

/** Saves whether AI apps may use the program, keeping every other
 *  preference on disk, and starts or stops the local service. */
async function setAppsEnabled(on: boolean): Promise<void> {
  usePreferencesStore.setState({ aiAppsEnabled: on })
  // With nothing saved yet, "system" is recorded as the language in use, so
  // the next launch opens in the same one.
  const saved = ((await window.api.loadPreferences()) ?? { language: 'system' }) as Record<string, unknown>
  const next = { ...saved, aiAppsEnabled: on }
  await window.api.savePreferences(next as never)
  window.api.sendPreferencesUpdate(next as never)
  await window.api.mcpSetEnabled(on)
}

export function AiConnectionPanel() {
  const { t, i18n } = useTranslation()
  const enabled = usePreferencesStore((s) => s.aiAppsEnabled)
  const allowed = useAiStore((s) => s.appsAllowed)
  const request = useAiStore((s) => s.appRequest)
  const [status, setStatus] = useState<McpStatus | null>(null)
  const [outcome, setOutcome] = useState<{ app: AiApp; ok: boolean; code: string } | null>(null)
  const [managing, setManaging] = useState(false)
  const [settings, setSettings] = useState('')
  const [open, setOpen] = useState<boolean | null>(savedOpen)

  const check = useCallback(async () => {
    try {
      const now = await invoke<McpStatus>('mcp_status')
      setStatus(now)
      // Decided once: connecting an app must not hide what came of it.
      const on = usePreferencesStore.getState().aiAppsEnabled
      setOpen((was) => was ?? !AI_APPS.some((app) => appRow(now[app], on).mark === 'ok'))
    } catch {
      setStatus(null)
      setOpen((was) => was ?? true)
    }
  }, [])
  useEffect(() => {
    void check()
    // Turning AI apps on starts the service a moment later.
    const later = setTimeout(() => void check(), 800)
    return () => clearTimeout(later)
  }, [check, enabled])
  useEffect(() => {
    window.api.mcpConnectorSettings().then((v) => setSettings(JSON.stringify(v, null, 2)), () => setSettings(''))
  }, [])

  const change = async (app: AiApp, what: 'add' | 'remove'): Promise<void> => {
    try {
      const code = await invoke<string>(COMMANDS[app][what])
      if (what === 'add' && !enabled) await setAppsEnabled(true)
      setOutcome({ app, ok: true, code })
    } catch (err) {
      setOutcome({ app, ok: false, code: String(err) })
    }
    await check()
  }

  const toggle = (): void => {
    setOpen(!open)
    try { localStorage.setItem(OPEN_KEY, open ? '0' : '1') } catch { /* viewing convenience only */ }
  }

  const name = (app: AiApp): string => t(`labiia.mcp.app.${app}`)
  const connected = status ? AI_APPS.filter((app) => appRow(status[app], enabled).mark === 'ok').map(name) : []
  const revoke = (
    <button type="button" className="secondary" onClick={() => useAiStore.getState().allowApps(false)}>{t('ai.pane.stopApps')}</button>
  )

  if (enabled && allowed && !managing) {
    return (
      <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '0 0 12px', padding: '8px 14px' }}>
        <MarkSign mark="ok" />
        <span style={{ flex: 1, minWidth: 200 }}>
          {connected.length ? t('labiia.mcp.summary', { apps: connected.join(', ') }) : t('labiia.mcp.summaryNoApp')}
        </span>
        {revoke}
        <button type="button" className="secondary" onClick={() => setManaging(true)}>{t('labiia.mcp.manage')}</button>
      </div>
    )
  }

  const time = (iso: string): string => new Date(iso).toLocaleString(i18n.language, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
  const connection = status ? steps(status, time) : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, margin: '0 0 12px', flexShrink: 1, minHeight: 120, overflowY: 'auto' }}>
      <section style={card} aria-label={t('labiia.mcp.appsTitle')}>
        <h3 style={{ ...title, margin: 0 }}>
          <button
            type="button"
            aria-expanded={!!open}
            aria-controls={open ? 'labiia-ai-apps' : undefined}
            onClick={toggle}
            className="labiia-disclosure"
          >
            <Icon icon={open ? faChevronDown : faChevronRight} style={{ width: 10, color: 'var(--text-muted)' }} />
            {t('labiia.mcp.appsTitle')}
          </button>
        </h3>
        {open && <div id="labiia-ai-apps" style={{ marginTop: 4 }}>
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {status && AI_APPS.map((app) => {
            const row = appRow(status[app], enabled)
            return (
              <li key={app} data-ai-app={app} style={{ padding: '6px 0', borderTop: app === AI_APPS[0] ? 'none' : '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ width: 130, color: 'var(--text-primary)' }}>{name(app)}</strong>
                  <span style={{ flex: 1, minWidth: 180, display: 'flex', gap: 6 }}>
                    <MarkSign mark={row.mark} />
                    <span>{t(`labiia.mcp.${row.state}`)}</span>
                  </span>
                  {row.add && (
                    <button type="button" aria-label={`${t(`labiia.mcp.${row.add}`)}: ${name(app)}`} onClick={() => void change(app, 'add')}>{t(`labiia.mcp.${row.add}`)}</button>
                  )}
                  {row.remove && (
                    <button type="button" className="secondary" aria-label={`${t('labiia.mcp.remove')}: ${name(app)}`} onClick={() => void change(app, 'remove')}>{t('labiia.mcp.remove')}</button>
                  )}
                </div>
                {outcome?.app === app && (
                  <p role={outcome.ok ? 'status' : 'alert'} style={{ ...note, color: messageColor(outcome.ok) }}>
                    {t(`labiia.mcp.outcome.${OUTCOMES.has(outcome.code) ? outcome.code : 'failed'}`, { detail: outcome.code })}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
        {status?.devBuild && <p style={note}>{t('labiia.mcp.devBuild')}</p>}

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, color: 'var(--text-primary)' }}>
          <input type="checkbox" checked={enabled} onChange={(e) => void setAppsEnabled(e.target.checked)} />
          {t('ai.apps.allow')}
        </label>

        {settings && (
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: 'pointer' }}>{t('ai.apps.otherApps')}</summary>
            <p style={note}>{t('ai.apps.otherAppsText')}</p>
            <pre style={{ fontSize: 11, padding: 8, background: 'var(--bg-panel)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', overflowX: 'auto', userSelect: 'text' }}>{settings}</pre>
          </details>
        )}
        {enabled && status && (
          <details style={{ marginTop: 6 }}>
            <summary style={{ cursor: 'pointer' }}>{t('labiia.mcp.details')}</summary>
            <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0' }}>
              {connection.map((s) => (
                <li key={s.key} style={{ display: 'flex', gap: 6 }}>
                  <MarkSign mark={s.mark} />
                  <span>{t(`labiia.mcp.${s.text}`, s.values)}</span>
                </li>
              ))}
            </ul>
            <button type="button" className="secondary" onClick={() => void check()}>{t('labiia.mcp.checkAgain')}</button>
          </details>
        )}
        {enabled && connection.some((s) => s.mark === 'problem') && (
          <p style={{ ...note, color: messageColor(false) }}>{t('labiia.mcp.hasProblem')}</p>
        )}
        </div>}
      </section>

      <section style={card} role={request ? 'alert' : undefined} aria-label={t('labiia.mcp.projectTitle')}>
        <h3 style={title}>{t('labiia.mcp.projectTitle')}</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <strong style={{ flex: 1, minWidth: 220, color: 'var(--text-primary)' }}>
            {allowed ? t('labiia.mcp.projectAllowed') : request ? t('ai.pane.appAsks', { name: request }) : t('ai.pane.appsTitle')}
          </strong>
          {allowed ? (
            <>
              {revoke}
              {enabled && <button type="button" className="secondary" onClick={() => setManaging(false)}>{t('labiia.mcp.fold')}</button>}
            </>
          ) : (
            <>
              {request && <button type="button" className="secondary" onClick={() => useAiStore.getState().setAppRequest(null)}>{t('ai.pane.notNow')}</button>}
              <button type="button" disabled={!enabled} onClick={() => useAiStore.getState().allowApps(true)}>{t('ai.pane.allowApps')}</button>
            </>
          )}
        </div>
        {!enabled && <p style={note}>{t('labiia.mcp.connectFirst')}</p>}
        <p style={note}>{t('ai.pane.responsibility')}</p>
        <p style={note}>{t('labiia.mcp.sharedNote')}</p>
      </section>
    </div>
  )
}
