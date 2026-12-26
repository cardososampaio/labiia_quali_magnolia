/** A count of people as it is written: short in the grid, in words elsewhere. */
import { formatNumber, t } from '../../i18n'
import type { CasesCell, WithoutValue } from './count-cases'

/** "3/8". Where nobody speaks there is nothing to count: a dash, not a zero. */
export function shortCount(cell: CasesCell): string {
  return cell.eligible.length === 0 ? '–' : `${formatNumber(cell.people.length)}/${formatNumber(cell.eligible.length)}`
}

/** "3 of 8". A spreadsheet would read "3/8" as a date. */
export function writtenCount(cell: CasesCell): string {
  return cell.eligible.length === 0 ? '' : t('labiia.cases.count.of', { n: formatNumber(cell.people.length), total: formatNumber(cell.eligible.length) })
}

/** One line for each characteristic that leaves participants out of its columns. */
export function withoutValueLines(all: WithoutValue[]): string[] {
  return all.map(({ name, missing, notApplicable }) => {
    const parts = [
      ...(missing.length > 0 ? [t('labiia.cases.count.missing', { count: missing.length })] : []),
      ...(notApplicable.length > 0 ? [t('labiia.cases.count.notApplicable', { count: notApplicable.length })] : [])
    ]
    return t('labiia.cases.count.outside', { name, who: parts.join('; ') })
  })
}
