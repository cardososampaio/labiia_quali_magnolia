import { useTranslation } from 'react-i18next'
import { useLabiiaState } from '../../labiia/state/store'
import { newRecordTableItem } from './report-records'
import type { ReportItem } from './report-export'

/** Adds a table of records to a report without dragging its type. */
export function AddRecordTable({ onAdd }: { onAdd: (item: ReportItem) => void }) {
  const { t } = useTranslation()
  const types = useLabiiaState((s) => s.data.recordTypes)
  if (types.length === 0) return null
  return (
    <select
      aria-label={t('labiia.records.report.add')}
      value=""
      onChange={(e) => e.target.value && onAdd(newRecordTableItem(e.target.value))}
      style={{ fontSize: 11, padding: '3px 6px', maxWidth: 200 }}
    >
      <option value="">{t('labiia.records.report.add')}…</option>
      {types.map((x) => <option key={x.guid} value={x.guid}>{x.name}</option>)}
    </select>
  )
}
