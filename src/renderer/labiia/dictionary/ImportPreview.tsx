/** What a file has of a dictionary, before it goes into the analysis. */
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useModal } from '../cases/speakers-modal'
import { takeCategories, type ReadDictionary } from './import-file'
import { readCategory, type Dictionary } from './model'

const LISTED = 50

export function ImportPreview({ fileName, read, current, ignoreAccents, onTake, onClose }: {
  fileName: string
  read: ReadDictionary
  current: Dictionary
  ignoreAccents: boolean
  onTake: (next: Dictionary) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.dictionary.${key}`, params ?? {})
  const modal = useModal(onClose)
  const shown = useMemo(() => read.categories.map((c) => ({ id: c.id, name: c.name, ...readCategory(c, ignoreAccents) })), [read, ignoreAccents])
  const problems = [
    ...read.problems.map((p) => tt(`lineProblem.${p.problem}`, { line: p.line })),
    ...shown.flatMap((c) => c.problems.map((p) => `${c.name}: ${tt(`problem.${p.problem}`, { form: p.form })}`))
  ]
  const hasOwn = current.categories.some((c) => c.terms.trim())
  return (
    <div className="modal-overlay" style={{ zIndex: 950 }}>
      <div className="modal labiia-dictionary-dialog" role="dialog" aria-modal="true" aria-labelledby="labiia-dictionary-import" {...modal}>
        <h2 id="labiia-dictionary-import">{tt('importTitle', { name: fileName })}</h2>
        <div className="labiia-dictionary-dialog-body">
          <table className="labiia-dictionary-table">
            <thead><tr><th>{tt('col.category')}</th><th className="num">{tt('terms')}</th><th>{tt('firstTerms')}</th></tr></thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="num">{c.terms.length}</td>
                  <td>{c.terms.slice(0, 6).map((x) => x.forms.join('; ')).join(' · ')}{c.terms.length > 6 ? ' …' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {read.namesSearched > 0 && <p className="labiia-cluster-notice">{tt('namesSearched', { count: read.namesSearched })}</p>}
          {problems.length > 0 && (
            <>
              <p><strong>{tt('importProblems', { count: problems.length })}</strong></p>
              <ul className="labiia-dictionary-problems">
                {problems.slice(0, LISTED).map((p, i) => <li key={i}>{p}</li>)}
                {problems.length > LISTED && <li>{tt('moreProblems', { count: problems.length - LISTED })}</li>}
              </ul>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>{t('common.cancel')}</button>
          {hasOwn && (
            <button type="button" className="secondary" disabled={!shown.length} onClick={() => onTake(takeCategories(current, read.categories, 'add'))}>{tt('importAdd')}</button>
          )}
          <button type="button" data-first disabled={!shown.length} onClick={() => onTake(takeCategories(current, read.categories, 'replace'))}>
            {tt(hasOwn ? 'importReplace' : 'importTake')}
          </button>
        </div>
      </div>
    </div>
  )
}
