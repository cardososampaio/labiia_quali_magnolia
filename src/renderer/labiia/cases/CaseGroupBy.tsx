/**
 * "Cases ▾", beside a Group-by zone: a column per case, or per value of a
 * characteristic of cases. The same can be had by dragging cases or a
 * characteristic there; this is the way that needs no mouse.
 */
import { useTranslation } from 'react-i18next'
import type { GroupByEntry } from '../../components/Analysis/group-by'
import type { AnalysisInitData } from '../../models/types'
import { CasesMenuButton } from './CasesMenuButton'
import { caseCategories } from './group-choices'

export function CaseGroupByButton({ data, onPick }: {
  data: Pick<AnalysisInitData, 'labiia' | 'tags' | 'categories'>
  onPick: (entry: GroupByEntry) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  if (!data.labiia?.cases.length) return null
  return (
    <CasesMenuButton
      label={t('labiia.cases.title')}
      title={t('labiia.cases.groupBy.button')}
      choices={[
        { key: 'cases', label: t('labiia.cases.title'), hint: t('labiia.cases.groupBy.eachHint'), pick: () => onPick({ kind: 'cases' }) },
        ...caseCategories(data).map((c) => ({
          key: c.guid, label: c.name, hint: t('labiia.cases.groupBy.valueHint'),
          pick: () => onPick({ kind: 'caseCategory', categoryGuid: c.guid, name: c.name })
        }))
      ]}
    />
  )
}
