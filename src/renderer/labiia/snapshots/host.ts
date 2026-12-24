/**
 * Saving and reopening the project belong to the main window (App.tsx),
 * which gives them here to the restore points.
 */
export interface SnapshotHost {
  save(opts?: { byThePerson?: boolean; quiet?: boolean }): Promise<{ ok: boolean; error?: string; lockedBy?: string }>
  reopen(filePath: string): Promise<'opened' | 'failed'>
}

let current: SnapshotHost | null = null

export function setSnapshotHost(host: SnapshotHost | null): void {
  current = host
}

/** None outside the main window. */
export function snapshotHost(): SnapshotHost | null {
  return current
}
