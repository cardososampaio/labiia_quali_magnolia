/**
 * The second reader, for difficult pages: what it is for, how much it takes,
 * and the buttons that bring it or delete it. It is never downloaded unasked.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../../i18n'
import { keepTabInside } from '../cases/speakers-modal'
import { ocrApi, type ExtraReader } from './api'
import { errorCode, errorText } from './errors'
import './ocr.css'

export function OcrExtraDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [state, setState] = useState<ExtraReader | null>(null)
  const [received, setReceived] = useState<number | null>(null)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  const downloading = useRef(false)

  useEffect(() => {
    alive.current = true
    const before = document.activeElement as HTMLElement | null
    dialog.current?.focus()
    return () => {
      alive.current = false
      if (downloading.current) void ocrApi.cancelDownload().catch(() => {})
      before?.focus()
    }
  }, [])
  useEffect(() => {
    ocrApi.extra.status().then((s) => { if (alive.current) setState(s) }).catch((e) => { if (alive.current) setError(errorText(e, t)) })
  }, [t])
  useEffect(() => ocrApi.extra.onDownloadProgress((p) => setReceived((now) => (now === null ? null : p.received))), [])

  const size = formatNumber((state?.size ?? 0) / 1_000_000, { maximumFractionDigits: 0 })
  const megabytes = (bytes: number): string => formatNumber(bytes / 1_000_000, { maximumFractionDigits: 1 })

  const download = async (): Promise<void> => {
    setError('')
    setReceived(0)
    downloading.current = true
    try {
      const now = await ocrApi.extra.download()
      if (alive.current) setState(now)
    } catch (e) {
      if (alive.current && errorCode(e) !== 'cancelled') setError(errorText(e, t))
    } finally {
      downloading.current = false
      if (alive.current) setReceived(null)
    }
  }
  const remove = async (): Promise<void> => {
    if (!(await window.api.askConfirm(t('labiia.ocr.extra.removeConfirm', { size }), t('labiia.ocr.extra.remove')))) return
    setError('')
    setRemoving(true)
    try {
      const now = await ocrApi.extra.remove()
      if (alive.current) setState(now)
    } catch (e) {
      if (alive.current) setError(errorText(e, t))
    } finally {
      if (alive.current) setRemoving(false)
    }
  }
  const cancel = (): void => { void ocrApi.cancelDownload().catch(() => {}) }

  return (
    <div className="modal-overlay">
      <div
        ref={dialog}
        className="modal labiia-ocr is-small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="labiia-ocr-extra-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') (received === null ? onClose : cancel)()
          keepTabInside(e, e.currentTarget)
        }}
      >
        <h2 id="labiia-ocr-extra-title">{t('labiia.ocr.extra.title')}</h2>
        {error && <p className="ocr-error" role="alert">{error}</p>}
        <p>{t('labiia.ocr.extra.about')}</p>
        <p className="ocr-note">{t('labiia.ocr.extra.how')}</p>
        {state && received === null && (
          <p className="ocr-consent" role="status">
            {t(state.installed ? 'labiia.ocr.extra.installed' : 'labiia.ocr.extra.downloadNeeded', { size })}
          </p>
        )}
        {state && received !== null && (
          <div role="status">
            <p>{t('labiia.ocr.downloading', { language: t('labiia.ocr.extra.name'), received: megabytes(received), total: megabytes(state.size) })}</p>
            <progress className="ocr-progress" max={state.size} value={received} aria-label={t('labiia.ocr.downloadProgress')} />
          </div>
        )}
        <div className="modal-actions">
          {received !== null ? (
            <button type="button" className="secondary" onClick={cancel}>{t('common.cancel')}</button>
          ) : (
            <>
              {state?.installed && <button type="button" className="secondary" disabled={removing} onClick={() => void remove()}>{t('labiia.ocr.extra.remove')}</button>}
              <button type="button" className={state && !state.installed ? 'secondary' : 'primary'} onClick={onClose}>{t('common.close')}</button>
              {state && !state.installed && <button type="button" className="primary" onClick={() => void download()}>{t('labiia.ocr.extra.download', { size })}</button>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
