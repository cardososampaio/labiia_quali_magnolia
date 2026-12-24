/**
 * Preferences → Support labiia_quali: contributions arrive by Pix, so the
 * panel copies the key for the person to paste in their bank's app. The key
 * is an email address: the screen names who receives, and the address only
 * leaves with the Copy button (or beside it, if the copy fails). There is no payment link: a Pix is always made from the bank's app.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PIX_KEY, PIX_RECIPIENT } from './config'

export function SupportPanel() {
  const { t } = useTranslation()
  const [note, setNote] = useState<string | null>(null)

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(PIX_KEY)
      setNote(t('labiia.support.copied'))
    } catch {
      setNote(t('labiia.support.copyFailed', { key: PIX_KEY }))
    }
  }

  return (
    <div style={{ marginBottom: 24, maxWidth: 560 }}>
      <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)' }}>
        {t('prefs.cat.support')}
      </h3>
      <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.6 }}>
        {t('labiia.support.text')}
      </p>
      <div
        style={{
          padding: '14px 16px',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-surface)'
        }}
      >
        <p style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', userSelect: 'text' }}>
          {t('labiia.support.call', { name: PIX_RECIPIENT })}
        </p>
        <button onClick={() => void copy()}>{t('labiia.support.copy')}</button>
        <span role="status" style={{ marginInlineStart: 10, fontSize: 12, color: 'var(--text-secondary)' }}>{note}</span>
      </div>
      <p style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.6 }}>
        {t('labiia.support.note')}
      </p>
    </div>
  )
}
