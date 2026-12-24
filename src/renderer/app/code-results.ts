/**
 * "Code all results" in the Query Results (in the pane or popped out).
 */
import { useQueryStore } from '../stores/query-store'
import { codeResults } from '../labiia/text-match/code-results' // labiia_quali

/** Code every current query result with `codeGuid`, as one change. */
export function codeAllResults(codeGuid: string): void {
  codeResults(useQueryStore.getState().results, codeGuid)
}
