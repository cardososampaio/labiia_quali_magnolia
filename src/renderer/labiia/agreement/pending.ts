/**
 * Decisions of a reconciliation not yet written into the project. They live
 * only while its window is open, so whatever would take it away asks first.
 */
import { t } from '../../i18n'

let pending = 0

export function setPendingDecisions(count: number): void {
  pending = count
}

/** True to go on: there is nothing to lose, or the person chose to lose it. */
export async function confirmDiscardingDecisions(): Promise<boolean> {
  if (pending === 0) return true
  return window.api.askConfirm(t('labiia.agreement.discardConfirm', { count: pending }), t('labiia.agreement.discard'))
}
