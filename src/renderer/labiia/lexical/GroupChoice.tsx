/** "Compare by": which attribute splits the texts in groups, and what that leaves out. */
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import type { LexicalGroups } from '../../models/lexical-api'
import { groupingAttributes } from './text-groups'

export function GroupChoice({ data, textIds, value, groups, onChange }: {
  data: AnalysisInitData
  textIds: string[]
  /** The attribute's guid; empty until one is chosen. */
  value: string
  groups: (LexicalGroups & { without: number }) | null
  onChange: (categoryGuid: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const choices = useMemo(() => groupingAttributes(data, textIds), [data, textIds])
  const chosen = data.categories.find((c) => c.guid === value)
  return (
    <label className="lex-field">
      <span className="lex-label">{t('labiia.lexical.groups.by')}</span>
      <select value={chosen ? value : ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('labiia.lexical.groups.choose')}</option>
        {/* A saved choice stays in the list when it no longer splits the texts. */}
        {chosen && !choices.some((c) => c.guid === value) && <option value={value}>{chosen.name}</option>}
        {choices.map((c) => <option key={c.guid} value={c.guid}>{t('labiia.lexical.groups.option', { name: c.name, count: c.groups })}</option>)}
      </select>
      <span className="lex-muted" role="status">
        {choices.length === 0 ? t('labiia.lexical.groups.noAttribute')
          : groups && groups.names.length < 2 ? t('labiia.lexical.groups.needsTwo')
            : groups && groups.without > 0 ? t('labiia.lexical.groups.without', { count: groups.without }) : ''}
      </span>
    </label>
  )
}
