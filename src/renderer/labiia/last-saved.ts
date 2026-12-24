/**
 * What the researcher changed since last saving the project, for the
 * question asked when the program closes.
 *
 * The project file is written automatically after each edit, so "unsaved"
 * here never means "not on disk": it means changed since the last save the
 * researcher asked for (Save, Save As, a memo's Save) or, without one, since
 * the project was opened. The native side asks the question and keeps the
 * file as it was at that point (src-tauri/src/labiia/close.rs and
 * last_saved.rs); this module tells it what has changed.
 */
import { invoke } from '@tauri-apps/api/core'
import { t } from '../i18n'
import { isUntitledName, useProjectStore } from '../stores/project-store'
import { projectHasContent } from '../app/project-file'
import { errorMessage } from '../utils/error-message'
import { usePreferencesStore } from '../stores/preferences-store'

let changed = false
let told = ''

function tell(): void {
  const p = useProjectStore.getState()
  const state = {
    changed: changed && (!!p.filePath || projectHasContent()),
    name: isUntitledName(p.name) ? t('project.untitled') : p.name
  }
  const now = JSON.stringify(state)
  if (now === told) return
  told = now
  void invoke('labiia_since_save', { state }).catch((err: unknown) => console.error('[since-save]', err))
}

function startOver(): void {
  changed = useProjectStore.getState().isDirty // edited while it was being saved
  tell()
}

/** Whether closing now would ask about changes. */
export function changedSinceSave(): boolean {
  return changed
}

/** A project was opened or created: closing without saving returns to this. */
export function projectOpenedAsSaved(): void {
  startOver()
}

/** A save the researcher asked for succeeded. */
export function savedByThePerson(): void {
  startOver()
}

useProjectStore.subscribe((p) => {
  if (p.isDirty) changed = true
  tell()
})

/** Whether the window is closing on the answer "No". */
export async function closingWithoutSaving(): Promise<boolean> {
  return invoke<boolean>('labiia_closing_without_saving').catch(() => false)
}

/** Puts the project file back as the researcher last saved it. Returns what
 *  to tell them when that failed: the project then still has the changes. */
export async function backToLastSaved(): Promise<string | null> {
  const { filePath } = useProjectStore.getState()
  if (!filePath) return null
  try {
    await invoke('labiia_back_to_last_saved', { filePath, userName: usePreferencesStore.getState().userName })
    return null
  } catch (err) {
    return t('labiia.close.backFailed', { error: errorMessage(err) })
  }
}
