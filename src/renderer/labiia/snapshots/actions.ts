/**
 * Creating, restoring and deleting restore points of the open project. A
 * point is a copy of the project file, so the project is saved first.
 */
import { t } from '../../i18n'
import { queueSave } from '../../app/save-queue'
import { useProjectStore } from '../../stores/project-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { historyFor, projectKey, useHistoryState } from '../code-history-model'
import { changedSinceSave } from '../last-saved'
import { recordEvent } from '../state/edit'
import { useLabiiaState } from '../state/store'
import { snapshotApi, type RestorePoint } from './api'
import { snapshotHost } from './host'
import { changesRefused, recordPoint, saveCurrent } from './common'
import { unionById, unionCodeHistories } from './histories'

function openPath(): string {
  const path = useProjectStore.getState().filePath
  if (!path) throw new Error(t('labiia.snapshots.neverSaved'))
  return path
}

/** A project just opened isn't saved until two frames have been drawn
 *  (App.tsx holds saves back so long), so wait for them before changing it. */
const opened = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))

/** A point the researcher asked for. */
export async function createPoint(label: string): Promise<RestorePoint | null> {
  const path = openPath()
  const untouched = !changedSinceSave()
  await saveCurrent()
  const point = await snapshotApi.create(path, label, false)
  if (point && !changesRefused()) {
    recordPoint(point)
    // Making a point is not a change the person has to decide about on closing.
    if (untouched) await snapshotHost()?.save({ byThePerson: true, quiet: true })
  }
  return point
}

/**
 * Puts the project back as it was at `point` and opens it again. What the
 * histories recorded since stays in them. False when the person kept a memo
 * window open.
 */
export async function restorePoint(point: RestorePoint): Promise<RestorePoint | false> {
  const path = openPath()
  const host = snapshotHost()
  if (!host) return false
  const refused = changesRefused()
  if (refused) throw new Error(t(refused === 'newer' ? 'labiia.snapshots.readOnlyNewer' : 'labiia.snapshots.readOnlyLocked'))
  if (!(await window.api.closeMemoWindows())) return false
  // A memo's Save sent from a closing window arrives a moment later.
  await new Promise((resolve) => setTimeout(resolve, 100))
  await saveCurrent()
  // In the queue of saves, so none writes the old project over the restored one.
  const done = await queueSave(async () => {
    const events = useLabiiaState.getState().events
    const history = historyFor(useProjectStore.getState())
    const userName = usePreferencesStore.getState().userName.trim()
    const before = await snapshotApi.restore(path, point.id, userName, t('labiia.snapshots.labelBefore'))
    return { events, history, before, outcome: await host.reopen(path) }
  })
  if (done.outcome !== 'opened') throw new Error(t('labiia.snapshots.reopenFailed'))
  await opened()
  useLabiiaState.setState((s) => ({ events: unionById(done.events, s.events) }))
  const project = useProjectStore.getState()
  useHistoryState.setState({ owner: projectKey(project), history: unionCodeHistories(done.history, historyFor(project)) })
  recordPoint(done.before)
  recordEvent({ scope: 'snapshot', action: 'restored', target: { name: point.label }, after: point.at }, { undoable: false })
  await host.save({ byThePerson: true, quiet: true })
  return done.before
}
