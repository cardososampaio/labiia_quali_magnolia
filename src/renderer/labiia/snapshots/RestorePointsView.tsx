/**
 * The restore points of the open project: list, create, restore, delete and
 * open the folder. Shown in its own window (RestorePointsDialog) and usable
 * as a tab of another.
 */
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../../i18n'
import { errorMessage } from '../../utils/error-message'
import { onLinux } from '../../utils/import-errors'
import { useProjectStore } from '../../stores/project-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { snapshotApi, type RestoreListing, type RestorePoint } from './api'
import { createPoint, restorePoint } from './actions'
import '../code-history.css'
import './snapshots.css'

export function RestorePointsView({ onRestored }: { onRestored?: () => void }) {
  const { t, i18n } = useTranslation()
  const filePath = useProjectStore((s) => s.filePath)
  const newer = useProjectStore((s) => !!s.newerFormat)
  const holder = useProjectStore((s) => s.checkoutMarker?.userName)
  const userName = usePreferencesStore((s) => s.userName.trim())
  const lockedByOther = holder !== undefined && holder !== userName
  const [listing, setListing] = useState<RestoreListing | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    if (!filePath) return setListing(null)
    try {
      const next = await snapshotApi.list(filePath)
      setListing(next)
      const ids = new Set(next.points.map((p) => p.id))
      setSelected((old) => new Set([...old].filter((id) => ids.has(id))))
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [filePath])
  useEffect(() => { void reload() }, [reload])

  const when = (at: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(at))
  const size = (bytes: number) =>
    bytes < 1024 * 1024
      ? t('labiia.snapshots.kilobytes', { size: formatNumber(Math.ceil(bytes / 1024)) })
      : t('labiia.snapshots.megabytes', { size: formatNumber(bytes / (1024 * 1024), { maximumFractionDigits: 1, minimumFractionDigits: 1 }) })

  const run = async (doing: string, work: () => Promise<void>) => {
    setBusy(doing)
    setError('')
    try {
      await work()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
      await reload()
    }
  }

  const create = () => run(t('labiia.snapshots.creating'), async () => {
    const point = await createPoint(label.trim())
    setLabel('')
    if (point?.inDataFolder) await window.api.showMessage(t(onLinux() ? 'labiia.snapshots.inDataFolderNoticeLinux' : 'labiia.snapshots.inDataFolderNotice'), 'info')
  })

  const restore = async (point: RestorePoint) => {
    const question = t('labiia.snapshots.restoreConfirm', { when: when(point.at), label: point.label || t('labiia.snapshots.noLabel') })
    if (!(await window.api.askConfirm(question, t('labiia.snapshots.restoreYes')))) return
    await run(t('labiia.snapshots.restoring'), async () => {
      const before = await restorePoint(point)
      if (!before) return
      await window.api.showMessage(t('labiia.snapshots.restored', { when: when(before.at) }), 'info')
      onRestored?.()
    })
  }

  const remove = async () => {
    const ids = [...selected]
    if (!(await window.api.askConfirm(t('labiia.snapshots.deleteConfirm', { count: ids.length }), t('common.delete')))) return
    await run(t('labiia.snapshots.deleting'), async () => {
      if (filePath) await snapshotApi.delete(filePath, ids)
    })
  }

  const openFolder = (inData: boolean) => run('', async () => {
    if (filePath) await snapshotApi.openFolder(filePath, inData)
  })

  const points = listing?.points ?? []
  const hasBeside = points.some((p) => !p.inDataFolder)
  const hasData = points.some((p) => p.inDataFolder)
  const all = points.length > 0 && selected.size === points.length

  if (!filePath) return <div className="labiia-snapshots"><p>{t('labiia.snapshots.neverSaved')}</p></div>

  return (
    <div className="labiia-snapshots">
      <p className="labiia-history-intro">{t('labiia.snapshots.intro')}</p>
      <p className="labiia-history-intro">
        <strong>{t('labiia.snapshots.sensitive')}</strong>{' '}
        {listing && <>{t('labiia.snapshots.where')} <code>{listing.folder}</code></>}
      </p>
      {listing && hasData && (
        <p className="labiia-history-paused">{t(onLinux() ? 'labiia.snapshots.alsoInDataFolderLinux' : 'labiia.snapshots.alsoInDataFolder')} <code>{listing.dataFolder}</code></p>
      )}
      {(newer || lockedByOther) && (
        <p className="labiia-history-paused">{t(newer ? 'labiia.snapshots.readOnlyNewer' : 'labiia.snapshots.readOnlyLocked')}</p>
      )}

      <form className="labiia-history-filters" onSubmit={(e) => { e.preventDefault(); void create() }}>
        <input
          type="text"
          value={label}
          maxLength={200}
          aria-label={t('labiia.snapshots.labelField')}
          placeholder={t('labiia.snapshots.labelField')}
          onChange={(e) => setLabel(e.target.value)}
        />
        <button type="submit" disabled={!!busy}>{t('labiia.snapshots.create')}</button>
      </form>

      <div role="status" className="labiia-history-muted">{busy}</div>
      {error && <p role="alert" className="labiia-history-paused">{error}</p>}

      <div className="labiia-history-table-wrap">
        {listing && points.length === 0 ? (
          <div className="labiia-history-empty">{t('labiia.snapshots.empty')}</div>
        ) : (
          <table className="labiia-history-table">
            <thead>
              <tr>
                <th scope="col">
                  <input
                    type="checkbox"
                    checked={all}
                    aria-label={t('labiia.snapshots.selectAll')}
                    onChange={() => setSelected(all ? new Set() : new Set(points.map((p) => p.id)))}
                  />
                </th>
                <th scope="col">{t('labiia.snapshots.date')}</th>
                <th scope="col">{t('labiia.snapshots.label')}</th>
                <th scope="col">{t('labiia.snapshots.kind')}</th>
                <th scope="col">{t('labiia.snapshots.size')}</th>
                <th scope="col">{t('labiia.snapshots.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      aria-label={t('labiia.snapshots.select', { when: when(p.at) })}
                      onChange={() => setSelected((old) => {
                        const next = new Set(old)
                        if (!next.delete(p.id)) next.add(p.id)
                        return next
                      })}
                    />
                  </td>
                  <td className="labiia-history-when">{when(p.at)}</td>
                  <td className="labiia-history-change">
                    {p.label}
                    {p.inDataFolder && <div className="labiia-history-muted">{t('labiia.snapshots.inDataFolder')}</div>}
                  </td>
                  <td>{t(p.automatic ? 'labiia.snapshots.automatic' : 'labiia.snapshots.manual')}</td>
                  <td className="labiia-history-when">{size(p.size)}</td>
                  <td>
                    <button
                      type="button"
                      className="secondary"
                      disabled={!!busy || newer || lockedByOther}
                      aria-label={t('labiia.snapshots.restoreOf', { when: when(p.at) })}
                      onClick={() => void restore(p)}
                    >
                      {t('labiia.snapshots.restore')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="labiia-history-filters">
        <button type="button" className="secondary" disabled={!!busy || selected.size === 0} onClick={() => void remove()}>
          {t('labiia.snapshots.deleteSelected', { n: selected.size })}
        </button>
        <button type="button" className="secondary" disabled={!hasBeside} onClick={() => void openFolder(false)}>
          {t('labiia.snapshots.openFolder')}
        </button>
        {hasData && (
          <button type="button" className="secondary" onClick={() => void openFolder(true)}>
            {t('labiia.snapshots.openDataFolder')}
          </button>
        )}
      </div>
    </div>
  )
}
