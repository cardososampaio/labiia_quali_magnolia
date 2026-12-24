/**
 * A search stopped for taking far too long gives no results, so the person
 * is told why: the same search only once until another one runs, as queries
 * run again whenever the data changes.
 */
import { t } from '../../i18n'
import { PatternError } from './regex'

let told = ''

export const isTooSlow = (err: unknown): boolean => err instanceof PatternError && err.problem === 'tooSlow'

export function tellTooSlow(search: unknown): void {
  const key = JSON.stringify(search)
  if (key === told) return
  told = key
  void window.api?.showMessage?.(t('labiia.search.error.tooSlow'), 'warning')
}

/** Another search ran to the end. */
export function searchFinished(): void {
  told = ''
}
