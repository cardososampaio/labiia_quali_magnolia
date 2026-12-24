/**
 * What both the researcher's points (actions.ts) and the automatic ones
 * (auto.ts) need. Kept apart so the screens that only ask for an automatic
 * point don't bring in the rest.
 */
import { t } from '../../i18n'
import { savesSettled } from '../../app/save-queue'
import { useProjectStore } from '../../stores/project-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { recordEvent } from '../state/edit'
import type { RestorePoint } from './api'
import { snapshotHost } from './host'

/** Why the open project can't be changed, or nothing. */
export function changesRefused(): 'newer' | 'locked' | null {
  const project = useProjectStore.getState()
  if (project.newerFormat) return 'newer'
  const marker = project.checkoutMarker
  return marker && marker.userName !== usePreferencesStore.getState().userName.trim() ? 'locked' : null
}

/** What is on screen goes to the file, as an automatic save would. */
export async function saveCurrent(): Promise<void> {
  await savesSettled()
  const host = snapshotHost()
  if (!host || changesRefused() || !useProjectStore.getState().isDirty) return
  const outcome = await host.save({ quiet: true })
  if (!outcome.ok) throw new Error(outcome.error ?? t('labiia.snapshots.lockedBy', { name: outcome.lockedBy }))
}

export function recordPoint(point: RestorePoint, origin: 'edit' | 'batch' = 'edit'): void {
  recordEvent({ scope: 'snapshot', action: 'created', origin, target: { name: point.label } }, { undoable: false })
}
