/**
 * "Fill with AI…", from the attribute grid (chosen columns of chosen rows) or
 * from records (a type and documents): what to fill. The rest of the window
 * is AiRequestDialog's.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { analysisLanguage } from '../../labiia/ai/analysis-language'
import { fillPreview, planFill, runFill, type FillPlan, type FillTargets } from '../../labiia/ai/fill-run'
import type { SubjectRef } from '../../labiia/state/model'
import { useLabiiaState } from '../../labiia/state/store'
import { AiRequestDialog, Check, someOf } from './AiRequestDialog'

export type FillRequest =
  | { kind: 'attributes'; subjects: SubjectRef[]; categoryGuids: string[] }
  | { kind: 'records'; typeGuid?: string }

interface Props {
  request: FillRequest
  /** `toViewer`: the person asked to see the proposals, so the screen
   *  underneath closes too. */
  onClose: (toViewer?: boolean) => void
}

export function FillDialog({ request, onClose }: Props) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.ai.fill.${key}`, params ?? {})
  const sources = useDocumentStore((s) => s.sources)
  const categories = useTagStore((s) => s.categories)
  const types = useLabiiaState((s) => s.data.recordTypes)
  const documents = useMemo(() => sources.filter((s) => s.sourceType !== 'image'), [sources])

  const [columns, setColumns] = useState<ReadonlySet<string>>(() => new Set(request.kind === 'attributes' ? request.categoryGuids : []))
  const [typeGuid, setTypeGuid] = useState(() => (request.kind === 'records' ? request.typeGuid ?? types[0]?.guid ?? '' : ''))
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [onlyEmpty, setOnlyEmpty] = useState(true)

  const targets = useMemo((): FillTargets => (request.kind === 'attributes'
    ? { kind: 'attributes', subjects: request.subjects, categoryGuids: [...columns] }
    : { kind: 'records', typeGuid, sourceGuids: documents.filter((d) => chosen.has(d.guid)).map((d) => d.guid) }
  ), [request, columns, typeGuid, chosen, documents])

  // Made again only while choosing: the run uses the plan it started with.
  const [plan, setPlan] = useState<FillPlan | null>(null)
  const started = useRef(false)
  useEffect(() => {
    if (!started.current) setPlan(planFill(targets, { onlyEmpty, language: analysisLanguage() }))
  }, [targets, onlyEmpty])

  const withheld = plan?.withheld.length ? [tt('withheld', { list: someOf(plan.withheld) })] : []
  const toggle = (set: ReadonlySet<string>, guid: string): Set<string> => {
    const next = new Set(set)
    if (!next.delete(guid)) next.add(guid)
    return next
  }
  const boxStyle = { border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', margin: 0, padding: '6px 10px 8px', minWidth: 0 } as const
  const listStyle = { maxHeight: 180, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4, padding: 4 } as const

  return (
    <AiRequestDialog
      title={tt('title')}
      intro={tt('intro')}
      plan={plan}
      blocked={plan?.tooLong}
      withheld={withheld}
      runLabel={tt('run')}
      previewNote={tt('previewNote')}
      preview={fillPreview}
      run={runFill}
      onStarted={() => { started.current = true }}
      onClose={onClose}
      notes={plan && (
        <>
          {plan.noInstruction.length > 0 && <p className="labiia-ai-note">{tt('noInstruction', { list: someOf(plan.noInstruction) })}</p>}
          {withheld.map((line) => <p key={line} className="labiia-ai-note">{line}</p>)}
          {plan.noText.length > 0 && <p className="labiia-ai-note">{tt('noText', { count: plan.noText.length, list: someOf(plan.noText) })}</p>}
          {plan.complete > 0 && <p className="labiia-ai-note">{tt('complete', { count: plan.complete })}</p>}
          {plan.tooLong && <p role="alert">{tt('tooLong')}</p>}
        </>
      )}
      results={(report) => (
        <>
          <li>{tt('done', { count: report.proposals })}</li>
          {report.flagged > 0 && <li>{tt('doneFlagged', { count: report.flagged })}</li>}
          {report.notStated > 0 && <li>{tt('doneNotStated', { count: report.notStated })}</li>}
          {report.unanswered > 0 && <li>{tt('doneUnanswered', { count: report.unanswered })}</li>}
        </>
      )}
    >
      {request.kind === 'attributes' ? (
        <fieldset style={boxStyle}>
          <legend>{tt('columns', { count: request.subjects.length })}</legend>
          <div style={listStyle}>
            {request.categoryGuids.map((guid) => <Check key={guid} label={categories.find((c) => c.guid === guid)?.name ?? ''} checked={columns.has(guid)} onChange={() => setColumns(toggle(columns, guid))} />)}
          </div>
        </fieldset>
      ) : (
        <>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {tt('type')}
            <select value={typeGuid} onChange={(e) => setTypeGuid(e.target.value)}>
              {types.map((type) => <option key={type.guid} value={type.guid}>{type.name}</option>)}
            </select>
          </label>
          <fieldset style={boxStyle}>
            <legend>{tt('documents', { count: chosen.size })}</legend>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="secondary" onClick={() => setChosen(new Set(documents.map((d) => d.guid)))}>{tt('selectAll')}</button>
              <button type="button" className="secondary" onClick={() => setChosen(new Set())}>{tt('selectNone')}</button>
            </div>
            <div style={listStyle}>
              {documents.map((d) => <Check key={d.guid} label={d.name} checked={chosen.has(d.guid)} onChange={() => setChosen(toggle(chosen, d.guid))} />)}
            </div>
          </fieldset>
        </>
      )}
      <div>
        <Check label={tt('onlyEmpty')} checked={onlyEmpty} onChange={() => setOnlyEmpty(!onlyEmpty)} />
        <p className="labiia-ai-muted" style={{ margin: '2px 0 0' }}>{tt('onlyEmptyHelp')}</p>
      </div>
    </AiRequestDialog>
  )
}
