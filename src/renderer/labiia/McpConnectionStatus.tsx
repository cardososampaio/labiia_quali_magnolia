/**
 * Preferences → AI Assistance: the connection that lets AI apps on this
 * computer (Claude Desktop and others) use labiia_quali, checked step by
 * step, so the researcher can tell which step stops an app from reaching
 * the program: the local service, the address the connector reads, the
 * program answering there, and Claude Desktop's entry for the connector.
 * The last step, an app actually reaching the program, is only confirmed by
 * a real call from the app. Nothing here shows the address's token, the
 * settings file's contents or any project content.
 */
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'

export type Registration = 'noClaude' | 'unreadable' | 'badSettings' | 'missing' | 'current' | 'otherProgram' | 'programMissing'

export interface McpStatus {
  enabled: boolean
  listening: boolean
  listenError: 'bindFailed' | 'endpointWriteFailed' | null
  sameFolder: boolean
  endpointFound: boolean
  reachable: boolean
  registration: Registration
  devBuild: boolean
  lastAppCall: string | null
}

type Mark = 'ok' | 'problem' | 'pending'
export interface Step {
  key: string
  mark: Mark
  /** i18n key under labiia.mcp. */
  text: string
  values?: Record<string, string>
}

/** Each step, in the order a call goes through them. */
export function steps(s: McpStatus, time: (iso: string) => string): Step[] {
  const out: Step[] = []
  out.push(
    s.listening
      ? { key: 'service', mark: 'ok', text: 'step.serviceOn' }
      : { key: 'service', mark: 'problem', text: s.listenError === 'endpointWriteFailed' ? 'step.serviceNoAddress' : 'step.serviceOff' }
  )
  out.push(
    !s.sameFolder
      ? { key: 'address', mark: 'problem', text: 'step.addressOtherFolder' }
      : s.endpointFound
        ? { key: 'address', mark: 'ok', text: 'step.addressFound' }
        : { key: 'address', mark: 'problem', text: 'step.addressMissing' }
  )
  out.push(s.reachable ? { key: 'answers', mark: 'ok', text: 'step.answers' } : { key: 'answers', mark: 'problem', text: 'step.noAnswer' })
  if (s.registration !== 'noClaude') {
    out.push({ key: 'claude', mark: s.registration === 'current' ? 'ok' : s.registration === 'otherProgram' ? 'pending' : 'problem', text: `registration.${s.registration}` })
  }
  out.push(
    s.lastAppCall
      ? { key: 'app', mark: 'ok', text: 'step.appReached', values: { time: time(s.lastAppCall) } }
      : { key: 'app', mark: 'pending', text: 'step.appPending' }
  )
  return out
}

const SYMBOL: Record<Mark, string> = { ok: '✓', problem: '✗', pending: '…' }
const COLOR: Record<Mark, string> = { ok: 'var(--success)', problem: 'var(--danger)', pending: 'var(--text-muted)' }
/** Read by screen readers, not shown: the mark's meaning, which the symbol only shows by its look. */
const HIDDEN: React.CSSProperties = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }
const note: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', margin: '6px 0', lineHeight: 1.5 }

/** The add and remove outcomes that have a message of their own. */
const OUTCOMES = new Set(['added', 'alreadyCurrent', 'removed', 'notPresent', 'devBuild', 'noClaudeDesktop', 'badClaudeSettings', 'unreadableClaudeSettings', 'changedMeanwhile', 'verifyFailed', 'backupFailed', 'writeFailed'])

export function McpConnectionStatus() {
  const { t, i18n } = useTranslation()
  const [status, setStatus] = useState<McpStatus | null>(null)
  const [outcome, setOutcome] = useState<{ ok: boolean; code: string } | null>(null)

  const check = useCallback(async () => {
    try {
      setStatus(await invoke<McpStatus>('mcp_status'))
    } catch {
      setStatus(null)
    }
  }, [])
  useEffect(() => {
    void check()
    // Turning AI apps on starts the service a moment after this appears.
    const later = setTimeout(() => void check(), 800)
    return () => clearTimeout(later)
  }, [check])

  const change = async (command: 'mcp_add_to_claude_desktop' | 'mcp_remove_from_claude_desktop') => {
    try {
      setOutcome({ ok: true, code: await invoke<string>(command) })
    } catch (err) {
      setOutcome({ ok: false, code: String(err) })
    }
    await check()
  }

  if (!status) return null
  const time = (iso: string) => new Date(iso).toLocaleString(i18n.language, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
  const reg = status.registration
  const canAdd = reg !== 'noClaude' && reg !== 'current' && reg !== 'badSettings' && reg !== 'unreadable'
  const canRemove = reg === 'current' || reg === 'otherProgram' || reg === 'programMissing'

  return (
    <div style={{ marginTop: 12 }} aria-live="polite">
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>{t('labiia.mcp.title')}</div>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: 12, lineHeight: 1.6 }}>
        {steps(status, time).map((s) => (
          <li key={s.key} style={{ display: 'flex', gap: 6 }}>
            <span aria-hidden style={{ color: COLOR[s.mark], width: 12, flexShrink: 0 }}>{SYMBOL[s.mark]}</span>
            <span>
              <span style={HIDDEN}>{t(`labiia.mcp.mark.${s.mark}`)} </span>
              {t(`labiia.mcp.${s.text}`, s.values)}
            </span>
          </li>
        ))}
      </ul>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        <button type="button" className="secondary" onClick={() => void check()}>{t('labiia.mcp.checkAgain')}</button>
        {canAdd && !status.devBuild && (
          <button type="button" onClick={() => void change('mcp_add_to_claude_desktop')}>
            {t(reg === 'missing' ? 'labiia.mcp.add' : 'labiia.mcp.fix')}
          </button>
        )}
        {canRemove && (
          <button type="button" className="secondary" onClick={() => void change('mcp_remove_from_claude_desktop')}>{t('labiia.mcp.remove')}</button>
        )}
      </div>
      {status.devBuild && reg !== 'noClaude' && <p style={note}>{t('labiia.mcp.devBuild')}</p>}
      {outcome && (
        <p role={outcome.ok ? 'status' : 'alert'} style={{ ...note, color: outcome.ok ? 'var(--success)' : 'var(--danger)' }}>
          {OUTCOMES.has(outcome.code) ? t(`labiia.mcp.outcome.${outcome.code}`) : t('labiia.mcp.outcome.failed', { detail: outcome.code })}
        </p>
      )}
      <p style={note}>{t('labiia.mcp.sharedNote')}</p>
    </div>
  )
}
