/** The restore point commands (src-tauri/src/labiia/snapshots.rs). */
import { invoke } from '@tauri-apps/api/core'

export interface RestorePoint {
  id: string
  /** ISO date and time, with the computer's offset. */
  at: string
  label: string
  automatic: boolean
  size: number
  /** Kept in the program's data folder: the one beside the project couldn't be written. */
  inDataFolder: boolean
}

export interface RestoreListing {
  points: RestorePoint[]
  folder: string
  dataFolder: string
}

export const snapshotApi = {
  list: (projectPath: string) => invoke<RestoreListing>('labiia_snapshot_list', { projectPath }),
  /** Null when an automatic point is not due yet. */
  create: (projectPath: string, label: string, automatic: boolean) =>
    invoke<RestorePoint | null>('labiia_snapshot_create', { projectPath, label, automatic }),
  delete: (projectPath: string, ids: string[]) => invoke<number>('labiia_snapshot_delete', { projectPath, ids }),
  /** Returns the point made of the project as it was before. */
  restore: (projectPath: string, id: string, userName: string, labelBefore: string) =>
    invoke<RestorePoint>('labiia_snapshot_restore', { projectPath, id, userName, labelBefore }),
  openFolder: (projectPath: string, inDataFolder: boolean) =>
    invoke('labiia_snapshot_open_folder', { projectPath, inDataFolder })
}
