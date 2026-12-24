/**
 * "Fill with AI…", from the attribute grid (chosen columns of chosen rows) or
 * from records (a type and documents): what to fill, which service, what
 * will be sent and how many calls it takes, then the progress. What comes
 * back is proposals in the AI Assistance Viewer; nothing is written here.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useModal } from '../../labiia/cases/speakers-modal'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import { analysisLanguage } from '../../labiia/ai/analysis-language'
import { isHosted, useAiConnections } from '../../labiia/ai/ai-connections-store'
import { fillPreview, planFill, runFill, type FillPlan, type FillReport, type FillTargets } from '../../labiia/ai/fill-run'
import { firstSendPending, markFirstSendSeen } from '../../labiia/ai/start-run'
import type { ModelConfig } from '../../labiia/ai/types'
import type { SubjectRef } from '../../labiia/state/model'
import { useLabiiaState } from '../../labiia/state/store'
import { canEditProject } from '../../labiia/tabular-import/attributes'
import { FirstSendNotice } from './Auto/FirstSendNotice'
import { ModelPicker } from './Auto/ModelPicker'
import { SendPreviewDialog } from './Auto/SendPreviewDialog'
import './Auto/ai-spec.css'

export type FillRequest =
  | { kind: 'attributes'; subjects: SubjectRef[]; categoryGuids: string[] }
  | { kind: 'records'; typeGuid?: string }

interface Props {
  request: FillRequest
  /** `toViewer`: the person asked to see the proposals, so the screen
   *  underneath closes too. */
  onClose: (toViewer?: boolean) => void
}

type Stage = { at: 'setup' | 'notice' } | { at: 'running'; done: number; total: number } | { at: 'done'; report: FillReport }

const LIST_SHOWN = 8

export function FillDialog({ request, onClose }: Props) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.ai.fill.${key}`, params ?? {})
  const sources = useDocumentStore((s) => s.sources)
  const categories = useTagStore((s) => s.categories)
  const types = useLabiiaState((s) => s.data.recordTypes)
  const { services, refresh } = useAiConnections()
  const documents = useMemo(() => sources.filter((s) => s.sourceType !== 'image'), [sources])

  const [columns, setColumns] = useState<ReadonlySet<string>>(() => new Set(request.kind === 'attributes' ? request.categoryGuids : []))
  const [typeGuid, setTypeGuid] = useState(() => (request.kind === 'records' ? request.typeGuid ?? types[0]?.guid ?? '' : ''))
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [onlyEmpty, setOnlyEmpty] = useState(true)
  const [model, setModel] = useState<ModelConfig | null>(null)
  const [preview, setPreview] = useState(false)
  const [stage, setStage] = useState<Stage>({ at: 'setup' })
  const cancelled = useRef(false)
  // Focus goes in, stays in and returns; a run is stopped by its own button.
  const modal = useModal(() => { if (stage.at !== 'running') close() })
  // Back from what will be sent, or on to the next step, the keyboard stays here.
  useEffect(() => {
    if (!preview && stage.at !== 'notice' && !modal.ref.current?.contains(document.activeElement)) modal.ref.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, stage.at])

  useEffect(() => {
    void refresh?.()
    // Closing the window stops the run.
    return () => { cancelled.current = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const targets = useMemo((): FillTargets => (request.kind === 'attributes'
    ? { kind: 'attributes', subjects: request.subjects, categoryGuids: [...columns] }
    : { kind: 'records', typeGuid, sourceGuids: documents.filter((d) => chosen.has(d.guid)).map((d) => d.guid) }
  ), [request, columns, typeGuid, chosen, documents])

  // Made again only while choosing: the run uses the plan it started with.
  const [plan, setPlan] = useState<FillPlan | null>(null)
  useEffect(() => {
    if (stage.at === 'setup') setPlan(planFill(targets, { onlyEmpty, language: analysisLanguage() }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets, onlyEmpty])

  const connected = services.some((s) => s.connected && !isHosted(s.id))
  const ready = !!plan && plan.calls > 0 && !plan.tooLong && !!model?.model.trim()

  const run = async (): Promise<void> => {
    if (!plan || !model || !canEditProject()) return
    cancelled.current = false
    setStage({ at: 'running', done: 0, total: plan.calls })
    const report = await runFill(plan, model, {
      progress: (done, total) => setStage({ at: 'running', done, total }),
      cancelled: () => cancelled.current
    })
    setStage({ at: 'done', report })
  }
  const start = async (): Promise<void> => {
    if (!model || !canEditProject()) return
    if (!useProjectStore.getState().filePath) return
    if (await firstSendPending(model.service)) setStage({ at: 'notice' })
    else await run()
  }

  const close = (toViewer?: boolean): void => {
    cancelled.current = true
    onClose(toViewer)
  }

  const list = (names: readonly string[]): string =>
    names.slice(0, LIST_SHOWN).join(', ') + (names.length > LIST_SHOWN ? '…' : '')
  const withheld = plan?.withheld.length ? [tt('withheld', { list: list(plan.withheld) })] : []
  const toggle = (set: ReadonlySet<string>, guid: string): Set<string> => {
    const next = new Set(set)
    if (!next.delete(guid)) next.add(guid)
    return next
  }
  const check = (key: string, label: string, checked: boolean, onChange: () => void) => (
    <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
    </label>
  )
  const boxStyle = { border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', margin: 0, padding: '6px 10px 8px', minWidth: 0 } as const
  const listStyle = { maxHeight: 180, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4, padding: 4 } as const
  const unsaved = !useProjectStore.getState().filePath

  const dialog = (
    <div className="modal-overlay labiia-ai-stacked">
      <div
        {...modal}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={tt('title')}
        style={{ width: 'min(620px, 94vw)', maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}
      >
        <h2 style={{ margin: 0 }}>{tt('title')}</h2>
        {stage.at === 'running' ? (
          <>
            <p role="status">{tt('progress', { done: stage.done, total: stage.total })}</p>
            <progress max={stage.total} value={stage.done} style={{ width: '100%' }} />
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => { cancelled.current = true }}>{t('common.cancel')}</button>
            </div>
          </>
        ) : stage.at === 'done' ? (
          <>
            {stage.report.discarded && <p role="alert">{tt('discarded')}</p>}
            {stage.report.error && <p role="alert">{tt('serviceError', { message: stage.report.error })}</p>}
            {stage.report.cancelled && <p>{tt('cancelled')}</p>}
            {!stage.report.discarded && (
              <ul style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.7 }}>
                <li>{tt('done', { count: stage.report.proposals })}</li>
                {stage.report.flagged > 0 && <li>{tt('doneFlagged', { count: stage.report.flagged })}</li>}
                {stage.report.notStated > 0 && <li>{tt('doneNotStated', { count: stage.report.notStated })}</li>}
                {stage.report.unanswered > 0 && <li>{tt('doneUnanswered', { count: stage.report.unanswered })}</li>}
              </ul>
            )}
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => close()}>{t('common.close')}</button>
              {stage.report.proposals > 0 && <button type="button" onClick={() => close(true)}>{tt('openViewer')}</button>}
            </div>
          </>
        ) : (
          <>
            <p className="labiia-ai-muted" style={{ margin: 0 }}>{tt('intro')}</p>
            {request.kind === 'attributes' ? (
              <fieldset style={boxStyle}>
                <legend>{tt('columns', { count: request.subjects.length })}</legend>
                <div style={listStyle}>
                  {request.categoryGuids.map((guid) => check(guid, categories.find((c) => c.guid === guid)?.name ?? '', columns.has(guid), () => setColumns(toggle(columns, guid))))}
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
                    {documents.map((d) => check(d.guid, d.name, chosen.has(d.guid), () => setChosen(toggle(chosen, d.guid))))}
                  </div>
                </fieldset>
              </>
            )}
            <div>
              {check('onlyEmpty', tt('onlyEmpty'), onlyEmpty, () => setOnlyEmpty(!onlyEmpty))}
              <p className="labiia-ai-muted" style={{ margin: '2px 0 0' }}>{tt('onlyEmptyHelp')}</p>
            </div>
            <ModelPicker value={model} onChange={setModel} />
            {!connected && <p role="alert">{tt('noService')}</p>}
            {unsaved && <p role="alert">{tt('unsaved')}</p>}
            {plan && plan.noInstruction.length > 0 && <p className="labiia-ai-note">{tt('noInstruction', { list: list(plan.noInstruction) })}</p>}
            {withheld.map((line) => <p key={line} className="labiia-ai-note">{line}</p>)}
            {plan && plan.noText.length > 0 && <p className="labiia-ai-note">{tt('noText', { count: plan.noText.length, list: list(plan.noText) })}</p>}
            {plan && plan.complete > 0 && <p className="labiia-ai-note">{tt('complete', { count: plan.complete })}</p>}
            {plan?.tooLong && <p role="alert">{tt('tooLong')}</p>}
            <p role="status" style={{ margin: 0 }}>{tt('calls', { count: plan?.calls ?? 0 })}</p>
            <div className="modal-actions">
              <button type="button" className="secondary" disabled={!plan || plan.calls === 0} onClick={() => setPreview(true)}>{tt('preview')}</button>
              <span style={{ flex: 1 }} />
              <button type="button" className="secondary" onClick={() => close()}>{t('common.cancel')}</button>
              <button type="button" disabled={!ready || unsaved} onClick={() => void start()}>{tt('run')}</button>
            </div>
          </>
        )}
      </div>
      {preview && plan && (() => {
        const sent = fillPreview(plan)
        return (
          <SendPreviewDialog
            instructions={[{ title: t('labiia.ai.preview.system'), text: sent.instructions }]}
            instructionsNote={tt('previewNote')}
            documents={sent.documents}
            size={sent.size}
            anonymize={false}
            withheld={withheld}
            onClose={() => setPreview(false)}
          />
        )
      })()}
      {stage.at === 'notice' && model && (
        <FirstSendNotice
          service={model.service}
          onContinue={() => void markFirstSendSeen(model.service).catch(() => undefined).then(run)}
          onBack={() => setStage({ at: 'setup' })}
        />
      )}
    </div>
  )
  return createPortal(dialog, document.body)
}
