/**
 * Restoring a point must not erase what happened after it: the histories of
 * the restored project get back the entries that were there just before.
 */
import type { CodeHistory, HistoryEntry } from '../code-history-model'

/** Both lists, each entry once, oldest first. The entry as it is `now` wins:
 *  a justification may have been written after the point was made. */
export function unionById<T extends { id: string; at: string }>(now: readonly T[], restored: readonly T[]): T[] {
  const seen = new Set(now.map((e) => e.id))
  return [...now, ...restored.filter((e) => !seen.has(e.id))].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

export function unionCodeHistories(now: CodeHistory, restored: CodeHistory): CodeHistory {
  const later: HistoryEntry[] = unionById(now.later ?? [], restored.later ?? [])
  return {
    version: 1,
    // Whether to go on recording is today's choice, not the point's.
    enabled: now.enabled,
    entries: unionById(now.entries, restored.entries),
    ...(later.length && { later })
  }
}
