/** "Export by case": the table of people-by-code.ts, with or without names. */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import { ExportTableButton } from '../tables/ExportTableButton'
import { CasesDialogFrame } from './CasesDialogFrame'
import { peopleByCodeTable } from './people-by-code'

export function PeopleByCodeExport({ data, sourceGuids, codeGuids }: { data: AnalysisInitData; sourceGuids: string[]; codeGuids: string[] }): JSX.Element | null {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [withNames, setWithNames] = useState(false)
  if (!data.labiia?.cases.length) return null
  return (
    <>
      <button className="secondary" style={{ fontSize: 10, padding: '3px 8px' }} onClick={() => setOpen(true)} disabled={codeGuids.length === 0} title={t('labiia.cases.count.exportHint')}>
        {t('labiia.cases.count.exportButton')}
      </button>
      {open && (
        <CasesDialogFrame title={t('labiia.cases.count.exportTitle')} onClose={() => setOpen(false)} width={460}>
          <p>{t('labiia.cases.count.exportAbout')}</p>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" autoFocus checked={withNames} onChange={(e) => setWithNames(e.target.checked)} />
            {t('labiia.cases.count.withNames')}
          </label>
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={() => setOpen(false)}>{t('common.close')}</button>
            <ExportTableButton getTable={() => peopleByCodeTable(data, sourceGuids, codeGuids, withNames)} />
          </div>
        </CasesDialogFrame>
      )}
    </>
  )
}
