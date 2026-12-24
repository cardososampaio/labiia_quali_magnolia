/**
 * The automatic restore point taken before changing many things at once.
 * Call it after the person confirmed and before applying the change:
 * `await beforeBulkChange(t('labiia.snapshots.reason.merge'))`. It never
 * stops the change, and does nothing when a point was made in the last ten
 * minutes or the project has no file yet.
 */
import { t } from '../../i18n'
import { errorMessage } from '../../utils/error-message'
import { onLinux } from '../../utils/import-errors'
import { useProjectStore } from '../../stores/project-store'
import { changesRefused, recordPoint, saveCurrent } from './common'
import { snapshotApi } from './api'
import { snapshotHost } from './host'

/** The same interval the native side keeps; asked here to skip the save too. */
const RECENT_MS = 10 * 60 * 1000

let running: Promise<void> | null = null
let toldAboutDataFolder = false

export function beforeBulkChange(reason: string): Promise<void> {
  running ??= take(reason).finally(() => { running = null })
  return running
}

async function take(reason: string): Promise<void> {
  const path = useProjectStore.getState().filePath
  if (!path || !snapshotHost() || changesRefused()) return
  try {
    const { points } = await snapshotApi.list(path)
    if (points.some((p) => p.automatic && Math.abs(Date.now() - Date.parse(p.at)) < RECENT_MS)) return
    await saveCurrent()
    const point = await snapshotApi.create(path, reason, true)
    if (!point) return
    recordPoint(point, 'batch')
    if (point.inDataFolder && !toldAboutDataFolder) {
      toldAboutDataFolder = true
      void window.api.showMessage(t(onLinux() ? 'labiia.snapshots.inDataFolderNoticeLinux' : 'labiia.snapshots.inDataFolderNotice'), 'info')
    }
  } catch (err) {
    console.error('[restore point]', err)
    void window.api.showMessage(t('labiia.snapshots.autoFailed', { error: errorMessage(err) }), 'warning')
  }
}
