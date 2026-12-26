/**
 * The window of what is asked of the AI service from a screen of the project
 * (values of attributes and records, drafts of summaries): the choices of
 * each, which service, what will be sent and how many calls it takes, then
 * the progress. What comes back is proposals; nothing is written here.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useModal } from '../../labiia/cases/speakers-modal'
import { useProjectStore } from '../../stores/project-store'
import type { AskOutcome, RunControls } from '../../labiia/ai/ask-jobs'
import { isHosted, useAiConnections } from '../../labiia/ai/ai-connections-store'
import type { SendSize, SentDocument } from '../../labiia/ai/send-preview'
import { firstSendPending, markFirstSendSeen } from '../../labiia/ai/start-run'
import type { ModelConfig } from '../../labiia/ai/types'
import { canEditProject } from '../../labiia/tabular-import/attributes'
import { FirstSendNotice } from './Auto/FirstSendNotice'
import { ModelPicker } from './Auto/ModelPicker'
import { SendPreviewDialog } from './Auto/SendPreviewDialog'
import './Auto/ai-spec.css'

export interface RequestReport extends AskOutcome { proposals: number }

type Stage<R> = { at: 'setup' | 'notice' } | { at: 'running'; done: number; total: number } | { at: 'done'; report: R }

interface Props<P extends { calls: number }, R extends RequestReport> {
  title: string
  intro: string
  /** What is chosen for this request. */
  children: ReactNode
  /** Made anew while choosing; the run uses the one it started with. */
  plan: P | null
  /** Said above the number of calls: what is left out, and why. */
  notes: ReactNode
  /** Something in the plan keeps it from running. */
  blocked?: boolean
  withheld: string[]
  runLabel: string
  previewNote: string
  preview: (plan: P) => { instructions: string; documents: SentDocument[]; size: SendSize }
  run: (plan: P, model: ModelConfig, on: RunControls) => Promise<R>
  /** The lines that say what came of it. */
  results: (report: R) => ReactNode
  /** Something being sent: the choices no longer change the plan. */
  onStarted?: () => void
  /** `toViewer`: the person asked to see the proposals in the Viewer. */
  onClose: (toViewer?: boolean) => void
}

export function AiRequestDialog<P extends { calls: number }, R extends RequestReport>({
  title, intro, children, plan, notes, blocked, withheld, runLabel, previewNote, preview, run, results, onStarted, onClose
}: Props<P, R>): JSX.Element {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.ai.fill.${key}`, params ?? {})
  const { services, refresh } = useAiConnections()
  const [model, setModel] = useState<ModelConfig | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [stage, setStage] = useState<Stage<R>>({ at: 'setup' })
  const cancelled = useRef(false)
  // Focus goes in, stays in and returns; a run is stopped by its own button.
  const modal = useModal(() => { if (stage.at !== 'running') close() })
  // Back from what will be sent, or on to the next step, the keyboard stays here.
  useEffect(() => {
    if (!previewing && stage.at !== 'notice' && !modal.ref.current?.contains(document.activeElement)) modal.ref.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewing, stage.at])

  useEffect(() => {
    void refresh?.()
    // Closing the window stops the run.
    return () => { cancelled.current = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const connected = services.some((s) => s.connected && !isHosted(s.id))
  const unsaved = !useProjectStore.getState().filePath
  const ready = !!plan && plan.calls > 0 && !blocked && !!model?.model.trim()

  const ask = async (): Promise<void> => {
    if (!plan || !model || !canEditProject()) return
    cancelled.current = false
    onStarted?.()
    setStage({ at: 'running', done: 0, total: plan.calls })
    const report = await run(plan, model, {
      progress: (done, total) => setStage({ at: 'running', done, total }),
      cancelled: () => cancelled.current
    })
    setStage({ at: 'done', report })
  }
  const start = async (): Promise<void> => {
    if (!model || !canEditProject()) return
    if (!useProjectStore.getState().filePath) return
    if (await firstSendPending(model.service)) setStage({ at: 'notice' })
    else await ask()
  }
  const close = (toViewer?: boolean): void => {
    cancelled.current = true
    onClose(toViewer)
  }

  const dialog = (
    <div className="modal-overlay labiia-ai-stacked">
      <div
        {...modal}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: 'min(620px, 94vw)', maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}
      >
        <h2 style={{ margin: 0 }}>{title}</h2>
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
            {!stage.report.discarded && <ul style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.7 }}>{results(stage.report)}</ul>}
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => close()}>{t('common.close')}</button>
              {stage.report.proposals > 0 && <button type="button" onClick={() => close(true)}>{tt('openViewer')}</button>}
            </div>
          </>
        ) : (
          <>
            <p className="labiia-ai-muted" style={{ margin: 0 }}>{intro}</p>
            {children}
            <ModelPicker value={model} onChange={setModel} />
            {!connected && <p role="alert">{tt('noService')}</p>}
            {unsaved && <p role="alert">{tt('unsaved')}</p>}
            {notes}
            <p role="status" style={{ margin: 0 }}>{tt('calls', { count: plan?.calls ?? 0 })}</p>
            <div className="modal-actions">
              <button type="button" className="secondary" disabled={!plan || plan.calls === 0} onClick={() => setPreviewing(true)}>{tt('preview')}</button>
              <span style={{ flex: 1 }} />
              <button type="button" className="secondary" onClick={() => close()}>{t('common.cancel')}</button>
              <button type="button" disabled={!ready || unsaved} onClick={() => void start()}>{runLabel}</button>
            </div>
          </>
        )}
      </div>
      {previewing && plan && (() => {
        const sent = preview(plan)
        return (
          <SendPreviewDialog
            instructions={[{ title: t('labiia.ai.preview.system'), text: sent.instructions }]}
            instructionsNote={previewNote}
            documents={sent.documents}
            size={sent.size}
            anonymize={false}
            withheld={withheld}
            onClose={() => setPreviewing(false)}
          />
        )
      })()}
      {stage.at === 'notice' && model && (
        <FirstSendNotice
          service={model.service}
          onContinue={() => void markFirstSendSeen(model.service).catch(() => undefined).then(ask)}
          onBack={() => setStage({ at: 'setup' })}
        />
      )}
    </div>
  )
  return createPortal(dialog, document.body)
}

const LIST_SHOWN = 8

/** The first names of a list that may be long. */
export const someOf = (names: readonly string[]): string =>
  names.slice(0, LIST_SHOWN).join(', ') + (names.length > LIST_SHOWN ? '…' : '')

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }): JSX.Element {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
    </label>
  )
}
