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
import { i18n, t } from '../i18n'
import { isUntitledName, useProjectStore } from '../stores/project-store'
import { projectHasContent } from '../app/project-file'
import { errorMessage } from '../utils/error-message'
import { usePreferencesStore } from '../stores/preferences-store'
import { aiFor, useAiState } from './ai/ai-project-state'

let changed = false
let savedAt: Date | null = null
let analysesThen = ''
let told = ''

/** The project's AI analyses and where each stands, as a value to compare. */
function analysesNow(): string {
  return (aiFor(useProjectStore.getState())?.analyses ?? []).map((a) => `${a.id}:${a.status}`).join('|')
}

function tell(): void {
  const p = useProjectStore.getState()
  const state = {
    changed: changed && (!!p.filePath || projectHasContent()),
    name: isUntitledName(p.name) ? t('project.untitled') : p.name,
    savedAt: savedAt ? savedAt.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) : null,
    hasFile: !!p.filePath,
    aiAnalysis: changed && analysesNow() !== analysesThen
  }
  const now = JSON.stringify(state)
  if (now === told) return
  told = now
  void invoke('labiia_since_save', { state }).catch((err: unknown) => console.error('[since-save]', err))
}

function startFrom(at: Date | null): void {
  changed = useProjectStore.getState().isDirty // edited while it was being saved
  savedAt = at
  analysesThen = analysesNow()
  tell()
}

/** Whether closing now would ask about changes. */
export function changedSinceSave(): boolean {
  return changed
}

/** A project was opened or created: closing without saving returns to this. */
export function projectOpenedAsSaved(): void {
  startFrom(null)
}

/** A save the researcher asked for succeeded. */
export function savedByThePerson(): void {
  startFrom(new Date())
}

useProjectStore.subscribe((p) => {
  if (p.isDirty) changed = true
  tell()
})
useAiState.subscribe(tell)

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
