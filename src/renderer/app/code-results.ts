/**
 * "Code all results" in the Query Results (in the pane or popped out).
 */
import { useQueryStore } from '../stores/query-store'
import { codeResults } from '../labiia/text-match/code-results' // labiia_quali
import { beforeBulkChange } from '../labiia/snapshots/auto' // labiia_quali
import { t } from '../i18n'

/** Code every current query result with `codeGuid`, as one change. */
export async function codeAllResults(codeGuid: string): Promise<void> {
  // The results as they were when asked, whatever is searched meanwhile.
  const { results } = useQueryStore.getState()
  if (results.length > 1) await beforeBulkChange(t('labiia.snapshots.reason.codeAll')) // labiia_quali
  codeResults(results, codeGuid)
}
