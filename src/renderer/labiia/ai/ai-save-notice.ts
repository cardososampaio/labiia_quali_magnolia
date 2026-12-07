/**
 * Files of AI analyses that did not fit in the project file.
 *
 * A save leaves out a working file of an analysis that passes the project
 * file's limits (see magnolia-core `qdpx/labiia_ai.rs`). Those files stay
 * only on this computer, so after every save the window asks the program
 * what the save left out (`ai_save_skipped`) and the status bar says so in
 * one line until a save leaves nothing out. The notice belongs to the
 * project file it was saved to, so another project opened later shows none.
 */
import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'

export interface AiSaveSkipped {
  /** The project file the save wrote. */
  filePath: string | null
  /** How many files the last save left out. */
  count: number
  /** The first of them, as `<analysis id>/<path>`. */
  first: string[]
}

export const useAiSaveNotice = create<AiSaveSkipped>(() => ({ filePath: null, count: 0, first: [] }))

/** After a save of `filePath`: keeps what it left out for the status bar. */
export async function checkAiSaveSkipped(filePath: string): Promise<void> {
  try {
    const r = await invoke<{ count?: unknown; first?: unknown } | null>('ai_save_skipped', { filePath })
    const count = typeof r?.count === 'number' && r.count > 0 ? r.count : 0
    const first = Array.isArray(r?.first) ? r.first.filter((f): f is string => typeof f === 'string') : []
    useAiSaveNotice.setState({ filePath, count, first: count ? first : [] })
  } catch {
    // The notice is a courtesy: a failed question leaves the last answer as it was.
  }
}
