/** The restore points window, and what the main window lends to the points. */
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { useLatest } from '../../utils/use-latest'
import { useModal } from '../cases/speakers-modal'
import { setSnapshotHost, type SnapshotHost } from './host'
import { RestorePointsView } from './RestorePointsView'

const useOpen = create<{ open: boolean }>(() => ({ open: false }))

export const openRestorePoints = (): void => useOpen.setState({ open: true })
const close = (): void => useOpen.setState({ open: false })

/** Mounted once in the main window. */
export function RestorePointsHost({ save, reopen }: SnapshotHost) {
  const host = useLatest({ save, reopen })
  useEffect(() => {
    setSnapshotHost({ save: (opts) => host.current.save(opts), reopen: (path) => host.current.reopen(path) })
    return () => setSnapshotHost(null)
  }, [host])
  return useOpen((s) => s.open) ? <RestorePointsDialog /> : null
}

function RestorePointsDialog() {
  const { t } = useTranslation()
  const modal = useModal(close)
  return (
    <div className="modal-overlay" onClick={close}>
      <div
        {...modal}
        className="modal labiia-history"
        role="dialog"
        aria-modal="true"
        aria-label={t('labiia.snapshots.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{t('labiia.snapshots.title')}</h2>
        <RestorePointsView onRestored={close} />
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={close}>{t('common.close')}</button>
        </div>
      </div>
    </div>
  )
}
