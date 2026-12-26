/**
 * "Draft with AI…", from a cell of the Framework Matrix: this cell, or every
 * cell of its row that has passages. The rest of the window is
 * AiRequestDialog's. The drafts wait beside their cells.
 */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import { analysisLanguage } from '../../labiia/ai/analysis-language'
import { draftPreview, planDrafts, runDrafts, type DraftPlan, type DraftTarget } from '../../labiia/ai/draft-run'
import { AiRequestDialog, Check, someOf } from './AiRequestDialog'

interface Props {
  data: AnalysisInitData
  matrixGuid: string
  /** The cell the person is in, and all of its row. */
  cell: DraftTarget
  line: DraftTarget[]
  onClose: (toViewer?: boolean) => void
}

export function DraftDialog({ data, matrixGuid, cell, line, onClose }: Props): JSX.Element {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.ai.draft.${key}`, params ?? {})
  const [whole, setWhole] = useState(false)
  const [onlyEmpty, setOnlyEmpty] = useState(true)
  const [started, setStarted] = useState<DraftPlan | null>(null)
  const current = useMemo(
    () => planDrafts(data, matrixGuid, whole ? line : [cell], { onlyEmpty: whole && onlyEmpty, language: analysisLanguage() }),
    [data, matrixGuid, whole, line, cell, onlyEmpty])
  const plan = started ?? current
  const withheld = plan.withheld.length ? [t('labiia.ai.fill.withheld', { list: someOf(plan.withheld) })] : []

  return (
    <AiRequestDialog
      title={tt('title')}
      intro={tt('intro')}
      plan={plan}
      withheld={withheld}
      runLabel={tt('run')}
      previewNote={tt('previewNote')}
      preview={draftPreview}
      run={runDrafts}
      onStarted={() => setStarted(plan)}
      onClose={onClose}
      notes={(
        <>
          {withheld.map((x) => <p key={x} className="labiia-ai-note">{x}</p>)}
          {plan.noText.length > 0 && <p className="labiia-ai-note">{t('labiia.ai.fill.noText', { count: plan.noText.length, list: someOf(plan.noText) })}</p>}
          {plan.complete > 0 && <p className="labiia-ai-note">{tt('written', { count: plan.complete })}</p>}
        </>
      )}
      results={(report) => (
        <>
          <li>{tt('done', { count: report.proposals })}</li>
          {report.flagged > 0 && <li>{tt('doneFlagged', { count: report.flagged })}</li>}
          {report.insufficient > 0 && <li>{tt('doneInsufficient', { count: report.insufficient })}</li>}
          {report.unanswered > 0 && <li>{tt('doneUnanswered', { count: report.unanswered })}</li>}
        </>
      )}
    >
      <div role="radiogroup" aria-label={tt('scope')} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {[false, true].map((all) => (
          <label key={String(all)} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="radio" name="labiia-draft-scope" checked={whole === all} onChange={() => setWhole(all)} />
            <span>{all ? tt('row', { name: cell.row.label }) : tt('cell')}</span>
          </label>
        ))}
      </div>
      {whole && <Check label={tt('onlyEmpty')} checked={onlyEmpty} onChange={() => setOnlyEmpty(!onlyEmpty)} />}
    </AiRequestDialog>
  )
}
