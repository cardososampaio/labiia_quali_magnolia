/**
 * What the Framework Matrix shows about cases: the menu that adds them as
 * rows, and, in a cell, what had been written for a case merged into the row's.
 */
import { useTranslation } from 'react-i18next'
import type { DisplayRow, SummaryData, SummaryRowEntry } from '../../components/Analysis/framework-matrix-model'
import { CasesMenuButton, type CasesChoice } from './CasesMenuButton'
import { caseCategories } from './group-choices'
import './matrix-cases.css'
import { absorbedTexts, rowsOfCases, withCaseRows, type CaseRowEntry } from './matrix-rows'

export function MatrixCasesButton({ data, onRows }: {
  data: SummaryData
  onRows: (change: (rows: SummaryRowEntry[]) => SummaryRowEntry[]) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  const cases = data.labiia?.cases ?? []
  if (cases.length === 0) return null
  const choice = (key: string, label: string, hint: string, rows: () => CaseRowEntry[]): CasesChoice =>
    ({ key, label, hint, pick: () => onRows((prev) => withCaseRows(data, prev, rows())) })
  const some = (role: 'participant' | 'moderator'): boolean => cases.some((c) => c.role === role)
  return (
    <CasesMenuButton
      label={t('labiia.cases.title')}
      title={t('labiia.cases.matrix.add')}
      choices={[
        ...(some('participant') ? [
          choice('participants', t('labiia.cases.matrix.participants'), t('labiia.cases.matrix.participantsHint'), () => rowsOfCases(data, 'participant')),
          choice('by-document', t('labiia.cases.matrix.byDocument'), t('labiia.cases.matrix.byDocumentHint'), () => rowsOfCases(data, 'participant', true))
        ] : []),
        ...(some('moderator') ? [choice('moderators', t('labiia.cases.matrix.moderators'), t('labiia.cases.matrix.participantsHint'), () => rowsOfCases(data, 'moderator'))] : []),
        ...caseCategories(data).map((c) => choice(c.guid, c.name, t('labiia.cases.matrix.valueHint'), () => [{ kind: 'caseCategory', categoryGuid: c.guid, name: c.name }]))
      ]}
    />
  )
}

/** Texts of merged cases, under the row's own: read here, and joined to it when asked. */
export function AbsorbedTexts({ row, codeGuid, summaries, onJoin }: {
  row: DisplayRow
  codeGuid: string
  summaries: Record<string, string>
  onJoin: (key: string) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  const texts = absorbedTexts(summaries, row, codeGuid)
  if (texts.length === 0) return null
  return (
    <div className="labiia-absorbed-texts">
      {texts.map(({ key, text }) => (
        <div key={key}>
          <span>{t('labiia.cases.matrix.absorbed')}</span>
          <p className="user-text">{text}</p>
          <button type="button" className="secondary" onClick={() => onJoin(key)}>{t('labiia.cases.matrix.join')}</button>
        </div>
      ))}
    </div>
  )
}
