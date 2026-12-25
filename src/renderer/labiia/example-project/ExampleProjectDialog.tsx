/**
 * "Example project": opens a copy of the project that comes with the program,
 * and brings the edition with videos and audio when the person asks for it.
 * The same window in the welcome screen and in the Start menu.
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { noteStyle, useModal } from '../cases/speakers-modal'
import { formatNumber } from '../../i18n'
import { errorMessage } from '../../utils/error-message'
import { exampleApi, type ExampleEdition, type ExampleStatus } from './api'

const useOpen = create<{ open: boolean }>(() => ({ open: false }))
export const openExampleProject = (): void => useOpen.setState({ open: true })
const close = (): void => useOpen.setState({ open: false })

/** Mounted once in the main window and once in the welcome window. */
export function ExampleProjectHost() {
  return useOpen((s) => s.open) ? <ExampleProjectDialog /> : null
}

const KNOWN = ['network', 'blocked', 'space', 'disk', 'hash', 'missing', 'unpublished']
const megabytes = (bytes: number): string => formatNumber(Math.max(1, Math.round(bytes / 1_000_000)))

function ExampleProjectDialog() {
  const { t, i18n } = useTranslation()
  const [status, setStatus] = useState<ExampleStatus | null>(null)
  const [received, setReceived] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const downloading = received !== null
  // A download goes on only while its window is open, where it can be seen and stopped.
  const leave = (): void => { if (downloading) void exampleApi.cancelDownload(); close() }
  const modal = useModal(leave)

  const fail = (e: unknown): void => {
    const detail = typeof e === 'string' ? e : errorMessage(e)
    const code = /(?:ocr|example)-([a-z]+)/.exec(detail)?.[1] ?? ''
    if (code === 'cancelled') return
    setError(KNOWN.includes(code) ? t(`labiia.example.error.${code}`) : t('labiia.example.error.other', { detail: detail.slice(0, 300) }))
  }
  const refresh = (): Promise<void> => exampleApi.status().then(setStatus)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the window opens
  useEffect(() => { refresh().catch(fail) }, [])
  useEffect(() => exampleApi.onProgress((p) => setReceived((was) => (was === null ? null : p.received))), [])

  const open = async (edition: ExampleEdition, fresh = false): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const path = await exampleApi.prepare(edition, fresh)
      close()
      // The way every recent project opens: it asks about unsaved work first.
      window.api.sendWelcomeAction(`open-recent:${path}`)
    } catch (e) {
      fail(e)
      setBusy(false)
    }
  }
  const download = async (): Promise<void> => {
    setReceived(0)
    setError('')
    try {
      await exampleApi.download()
    } catch (e) {
      fail(e)
    }
    setReceived(null)
    await refresh().catch(fail)
  }

  const media = status?.media
  return (
    <div className="modal-overlay" onClick={leave} data-no-drag>
      <div
        {...modal}
        className="modal"
        style={{ maxWidth: 520, maxHeight: '90vh', overflowY: 'auto', textAlign: 'start' }}
        role="dialog"
        aria-modal="true"
        aria-label={t('labiia.example.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{t('labiia.example.title')}</h2>
        <p>{t('labiia.example.what')}</p>
        <p>{t('labiia.example.byAi')}</p>
        {!i18n.language.startsWith('pt') && <p>{t('labiia.example.inPortuguese')}</p>}
        {status && !status.packaged && !status.copy && <p role="status">{t('labiia.example.error.missing')}</p>}
        {status && (status.packaged || status.copy) && (
          <>
            <p style={noteStyle}>{status.copy ? t('labiia.example.copyThere', { folder: status.folder }) : t('labiia.example.copyWillBe', { folder: status.folder })}</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" data-first disabled={busy || downloading} onClick={() => void open('base')}>
                {status.copy ? t('labiia.example.continue') : t('labiia.example.open')}
              </button>
              {status.copy && status.packaged && (
                <button type="button" className="secondary" disabled={busy || downloading} onClick={() => void open('base', true)}>{t('labiia.example.newCopy')}</button>
              )}
            </div>
          </>
        )}
        {media && (media.published || media.copy) && (
          <section style={{ marginTop: 18, paddingTop: 12, borderTop: '1px solid var(--border-color)' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 13 }}>{t('labiia.example.mediaTitle')}</h3>
            <p>{t('labiia.example.mediaWhat')}</p>
            {downloading ? (
              <div role="status">
                <progress style={{ width: '100%' }} value={received} max={media.size} aria-label={t('labiia.example.downloading')} />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span>{t('labiia.example.progress', { received: formatNumber(Math.round(received / 1_000_000)), total: megabytes(media.size) })}</span>
                  <button type="button" className="secondary" onClick={() => void exampleApi.cancelDownload()}>{t('common.cancel')}</button>
                </div>
              </div>
            ) : media.copy ? (
              <button type="button" className="secondary" disabled={busy} onClick={() => void open('media')}>{t('labiia.example.openMedia')}</button>
            ) : (
              <button type="button" className="secondary" disabled={busy} onClick={() => void download()}>{t('labiia.example.download', { size: megabytes(media.size) })}</button>
            )}
          </section>
        )}
        {error && <p role="alert" style={{ color: 'var(--danger)', marginTop: 10 }}>{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={leave}>{t('common.close')}</button>
        </div>
      </div>
    </div>
  )
}
