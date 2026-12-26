/**
 * Who is in a count of people: first the people, and from each one what they
 * said. Those without the code are listed too, since "3 of 8" is also about
 * the other five.
 */
import { useTranslation } from 'react-i18next'
import type { AnalysisCase } from '../system-codes/analysis-data'
import { CasesDialogFrame } from './CasesDialogFrame'
import type { CasesCell } from './count-cases'
import { writtenCount } from './count-cases-text'
import './matrix-cases.css'

export function CasesInCell({ cell, title, cases, onOpen, onClose }: {
  cell: CasesCell
  title: string
  cases: AnalysisCase[]
  /** Lists what a person said, in the query results. */
  onOpen: (caseGuid: string) => void
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const byGuid = new Map(cases.map((c) => [c.codeGuid, c]))
  const shared = new Set(cases.map((c) => c.name).filter((n, i, all) => all.indexOf(n) !== i))
  const nameOf = (guid: string): string => {
    const c = byGuid.get(guid)
    return !c ? guid : shared.has(c.name) && c.aliases.length > 0 ? `${c.name} (${c.aliases.join(', ')})` : c.name
  }
  const withCode = new Set(cell.people.map((p) => p.caseGuid))
  const others = cell.eligible.filter((g) => !withCode.has(g))
  return (
    <CasesDialogFrame title={title} onClose={onClose} width={440}>
      <p>{t('labiia.cases.count.participants', { of: writtenCount(cell) })}</p>
      <ul className="labiia-cases-scroll labiia-cell-people">
        {cell.people.map(({ caseGuid, passages }, i) => (
          <li key={caseGuid}>
            <button type="button" className="secondary" autoFocus={i === 0} onClick={() => onOpen(caseGuid)}>
              <span>{nameOf(caseGuid)}</span>
              <span>{t('labiia.cases.count.passages', { count: passages })}</span>
            </button>
          </li>
        ))}
      </ul>
      {others.length > 0 && <p className="labiia-cell-others">{t('labiia.cases.count.without', { names: others.map(nameOf).join(', ') })}</p>}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>{t('common.close')}</button>
      </div>
    </CasesDialogFrame>
  )
}
