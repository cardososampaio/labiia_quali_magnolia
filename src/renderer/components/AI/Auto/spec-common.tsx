/**
 * What the settings screens of the automatic AI analyses share: the
 * project data and the state Run depends on, the corpus choice (the same as
 * the lexical analyses'), the anonymisation box, the reasons Run is
 * disabled, and the way from Run to a started analysis (warning, then the
 * first-send notice, then the start).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../../models/types'
import { Icon, faChevronDown, faChevronRight } from '../../Icon'
import { DocumentSelector, type DocumentFilterState } from '../../DocumentSelector/DocumentSelector'
import { ManualSelectButton } from '../../ItemPicker/ManualSelectButton'
import { SegmentedControl } from '../../Analysis/SegmentedControl'
import { applySurveyCellScope, filteredSourcesOf } from '../../Analysis/analysis-helpers'
import type { LexicalSource } from '../../Lexical/lexical-units'
import { useCodeStore } from '../../../stores/code-store'
import { useProjectStore } from '../../../stores/project-store'
import { SERVICE_NAMES, openAiConnections, useAiConnections } from '../../../labiia/ai/ai-connections-store'
import {
  BLOCKER_KEYS,
  alongside,
  analysisData,
  firstSendPending,
  markFirstSendSeen,
  listedRunning,
  startErrorText,
  useAiRunState,
  watchRuns,
  type AnalysisSpec,
  type RunBlocker
} from '../../../labiia/ai/start-run'
import type { AnalysisKind, ModelConfig, ServiceId } from '../../../labiia/ai/types'
import { FirstSendNotice } from './FirstSendNotice'
import '../../Lexical/Lexical.css'
import '../../../labiia/ai/ai-connections.css'
import './ai-spec.css'

export type StartFn = (kind: AnalysisKind, spec: AnalysisSpec) => Promise<string>

/** The project data and what Run depends on outside the screen's own fields. */
export function useSpecContext(dataProp?: AnalysisInitData) {
  const { services, refresh } = useAiConnections()
  const known = useAiRunState((s) => s.running)
  const [listed, setListed] = useState<Record<string, string[]>>({})
  const saved = useProjectStore((s) => !!s.filePath)
  // Read again when the codes change (an approved draft becomes a description).
  const codes = useCodeStore((s) => s.codes)

  useEffect(() => {
    void refresh()
    watchRuns()
  }, [refresh])

  useEffect(() => {
    let alive = true
    void listedRunning().then((running) => {
      if (alive) setListed(running)
    })
    return () => {
      alive = false
    }
  }, [known])

  // `codes` is not read here: it only says when the project data changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => dataProp ?? analysisData(), [dataProp, codes])
  return {
    data,
    anyConnected: services.some((s) => s.connected),
    /** What the analyses in progress mean for a new one with these models. */
    alongside: (...models: (ModelConfig | null)[]) => alongside(joined(known, listed), ...models),
    saved
  }
}

/** The analyses in progress from both sources: the services come from the one that knows them. */
function joined(known: Record<string, string[]>, listed: Record<string, string[]>): Record<string, string[]> {
  const out = { ...listed }
  for (const [id, services] of Object.entries(known)) if (services.length || !out[id]) out[id] = services
  return out
}

export interface CorpusChoice {
  source: LexicalSource
  codes: string[]
  includeSubcodes: boolean
  docFilter: DocumentFilterState
}

/** The documents the filter leaves (every document when nothing is chosen). */
export function filteredDocuments(data: AnalysisInitData, f: DocumentFilterState): string[] {
  return filteredSourcesOf(data, f)
}

/** The project with only the survey answers the filter keeps: choosing a
 *  characteristic of respondents never sends the other respondents' answers. */
export function filteredAnswers(data: AnalysisInitData, f: DocumentFilterState): AnalysisInitData {
  return applySurveyCellScope(data, f)
}

// The same empty values on every render: the document selector reports a
// new filter whenever its data changes, and a fresh `{}` would be a change.
const NO_MEMBERS: NonNullable<AnalysisInitData['respondentTagMembers']> = {}
const NO_LABELS: NonNullable<AnalysisInitData['surveyEntityLabels']> = {}

/** Documents or codes, as in the lexical analyses. */
export function CorpusPicker({
  data,
  value,
  onChange,
  summary
}: {
  data: AnalysisInitData
  value: CorpusChoice
  onChange: (change: Partial<CorpusChoice>) => void
  summary: ReactNode
}) {
  const { t } = useTranslation()
  const [docsOpen, setDocsOpen] = useState(value.source === 'documents')
  return (
    <section className="labiia-ai-spec-section">
      <div className="lex-codes-head">
        <span className="lex-section-title">{t('labiia.ai.spec.corpus')}</span>
        <span className="lex-section-summary">{summary}</span>
      </div>
      <div className="lex-field">
        <span className="lex-label">{t('labiia.lexical.whatToAnalyse')}</span>
        <SegmentedControl
          value={value.source}
          label={t('labiia.lexical.whatToAnalyse')}
          onChange={(v) => {
            onChange({ source: v as LexicalSource })
            setDocsOpen(v === 'documents')
          }}
          options={[
            { value: 'documents', label: t('labiia.lexical.documents') },
            { value: 'codes', label: t('labiia.lexical.codes') }
          ]}
        />
      </div>
      {value.source === 'codes' && (
        <>
          <div className="lex-codes-head" style={{ marginTop: 8 }}>
            <ManualSelectButton
              kinds={['code']}
              data={data}
              title={t('labiia.lexical.codes')}
              label={value.codes.length ? t('labiia.lexical.changeCodes') : t('labiia.lexical.chooseCodes')}
              onPicked={(picked) => onChange({ codes: [...new Set([...value.codes, ...(picked.code ?? []).map((c) => c.guid)])] })}
            />
            <label className="lex-field-check">
              <input type="checkbox" checked={value.includeSubcodes} onChange={(e) => onChange({ includeSubcodes: e.target.checked })} />
              <span>{t('labiia.lexical.includeSubcodes')}</span>
            </label>
          </div>
          <CodeChips data={data} guids={value.codes} onRemove={(g) => onChange({ codes: value.codes.filter((x) => x !== g) })} />
        </>
      )}
      <div className="lex-section-toggle labiia-ai-spec-toggle" onClick={() => setDocsOpen(!docsOpen)}>
        <Icon icon={docsOpen ? faChevronDown : faChevronRight} style={{ fontSize: 12, color: 'var(--text-muted)' }} />
        <span className="lex-label">{value.source === 'codes' ? t('labiia.lexical.limitToDocumentsOptional') : t('labiia.lexical.selectDocuments')}</span>
      </div>
      {docsOpen && (
        <div className="labiia-ai-spec-documents">
          <DocumentSelector
            flatFilter="union"
            sources={data.sources}
            tags={data.tags}
            categories={data.categories}
            folders={data.folders}
            sourceFolder={data.sourceFolder}
            tagMembers={data.tagMembers}
            respondentTagMembers={data.respondentTagMembers ?? NO_MEMBERS}
            questionTagMembers={data.questionTagMembers ?? NO_MEMBERS}
            surveyEntityLabels={data.surveyEntityLabels ?? NO_LABELS}
            noCases
            filter={value.docFilter}
            onChange={(docFilter) => onChange({ docFilter })}
          />
        </div>
      )}
    </section>
  )
}

export function CodeChips({ data, guids, onRemove }: { data: AnalysisInitData; guids: string[]; onRemove: (guid: string) => void }) {
  const { t } = useTranslation()
  if (guids.length === 0) return null
  return (
    <div className="lex-chips">
      {guids.map((g) => {
        const code = data.codes.find((c) => c.guid === g)
        return (
          <span key={g} className="lex-chip" style={{ borderColor: code?.color ?? 'var(--border)' }}>
            {code?.name ?? g}
            <button className="lex-chip-x" title={t('labiia.lexical.remove')} onClick={() => onRemove(g)}>×</button>
          </span>
        )
      })}
    </div>
  )
}

/** "Anonimizar a saída", with a caption that says what each state means. */
export function AnonymizeBox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useTranslation()
  return (
    <section className="labiia-ai-spec-section">
      <label className="lex-field-check labiia-ai-anonymize">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{t('labiia.ai.spec.anonymize')}</span>
      </label>
      <p className="labiia-ai-note labiia-ai-anonymize-caption">{checked ? t('labiia.ai.spec.anonymizeOn') : t('labiia.ai.spec.anonymizeOff')}</p>
    </section>
  )
}

/** What the masking keeps from this run, in sentences. */
export function useWithheld(withheld: { hidden: number; excluded: string[] }): string[] {
  const { t } = useTranslation()
  return [
    ...(withheld.hidden ? [t('labiia.ai.spec.withheldHidden', { count: withheld.hidden })] : []),
    ...(withheld.excluded.length ? [t('labiia.ai.spec.withheldDocuments', { count: withheld.excluded.length, names: withheld.excluded.join(', ') })] : [])
  ]
}

/** The footer: why Run is disabled, a failed start, Preview, Cancel and Run. */
export function RunBar({
  blockers,
  extraReasons = [],
  shared = null,
  error,
  starting,
  onRun,
  onCancel,
  onPreview
}: {
  blockers: RunBlocker[]
  /** Reasons already in the interface language. */
  extraReasons?: string[]
  /** The service another analysis in progress also uses. It does not stop this one. */
  shared?: ServiceId | null
  error: string | null
  starting: boolean
  onRun: () => void
  onCancel: () => void
  /** Opens "what will be sent". */
  onPreview?: () => void
}) {
  const { t } = useTranslation()
  const reasons = [...blockers.map((b) => t(BLOCKER_KEYS[b])), ...extraReasons]
  return (
    <>
      {reasons.length > 0 && (
        <ul className="labiia-ai-blockers" aria-live="polite">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {shared && (
        <p className="labiia-ai-warning" role="status" data-testid="ai-shared-service">
          {t(shared === 'ollama' ? 'labiia.ai.spec.sharesComputer' : 'labiia.ai.spec.sharesPlan', { service: SERVICE_NAMES[shared] })}
        </p>
      )}
      {error && <p className="labiia-ai-error" role="alert">{error}</p>}
      <div className="modal-actions">
        {blockers.includes('noService') && <button onClick={openAiConnections}>{t('labiia.ai.spec.openConnections')}</button>}
        {onPreview && <button onClick={onPreview}>{t('labiia.ai.preview.open')}</button>}
        <button onClick={onCancel}>{t('labiia.ai.spec.cancel')}</button>
        <button className="primary" disabled={reasons.length > 0 || starting} title={reasons.join('\n') || undefined} onClick={onRun}>
          {starting ? t('labiia.ai.spec.starting') : t('labiia.ai.spec.run')}
        </button>
      </div>
    </>
  )
}

type Stage = { at: 'idle' } | { at: 'warning' } | { at: 'notice'; service: ServiceId; then: () => void } | { at: 'starting' }

/**
 * From Run to a started analysis: the warning first; then, the first time a
 * service is used, the notice that the corpus goes to it; then the start.
 * The settings are taken when Run is clicked. `askFirstSend` also guards
 * other sends of project text (draft definitions).
 */
export function useRunFlow(kind: AnalysisKind, onStart: StartFn, onClose: () => void) {
  const [stage, setStage] = useState<Stage>({ at: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const pending = useRef<AnalysisSpec | null>(null)

  const askFirstSend = useCallback(async (service: ServiceId, then: () => void) => {
    if (await firstSendPending(service)) setStage({ at: 'notice', service, then })
    else then()
  }, [])

  const start = useCallback(
    async (spec: AnalysisSpec) => {
      setStage({ at: 'starting' })
      setError(null)
      try {
        await onStart(kind, spec)
        setStage({ at: 'idle' })
        onClose()
      } catch (e) {
        setError(startErrorText(e))
        setStage({ at: 'idle' })
      }
    },
    [kind, onStart, onClose]
  )

  const begin = (spec: AnalysisSpec): void => {
    pending.current = spec
    setError(null)
    setStage({ at: 'warning' })
  }

  const confirmWarning = (): void => {
    const spec = pending.current
    if (!spec) return
    setStage({ at: 'idle' })
    void askFirstSend(spec.main.service, () => void start(spec))
  }

  const back = (): void => setStage({ at: 'idle' })

  const notice =
    stage.at === 'notice' ? (
      <FirstSendNotice
        service={stage.service}
        onBack={back}
        onContinue={() => {
          const then = stage.then
          setStage({ at: 'idle' })
          void markFirstSendSeen(stage.service).catch(() => undefined).then(then)
        }}
      />
    ) : null

  return { stage: stage.at, error, setError, begin, confirmWarning, back, askFirstSend, notice, pending }
}

/**
 * The modal frame of a settings screen. A click outside it does nothing,
 * so a stray click never discards what was typed: it closes only through
 * its buttons or Escape. Escape counts only from inside the frame itself
 * (a window opened from it, like the item picker, handles its own).
 */
export function SpecFrame({ title, intro, onClose, children }: { title: string; intro: string; onClose: () => void; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => frame.current?.focus(), [])
  return (
    <div className="modal-overlay">
      <div
        ref={frame}
        className="modal labiia-ai-spec"
        role="dialog"
        aria-label={title}
        onKeyDown={(e) => { if (e.key === 'Escape' && frame.current?.contains(e.target as Node)) onClose() }}
        tabIndex={-1}
      >
        <h2>{title}</h2>
        <p className="labiia-ai-intro">{intro}</p>
        <div className="labiia-ai-spec-body">{children}</div>
      </div>
    </div>
  )
}

/** One choice among a few, with what the chosen option means. */
export function ChoiceField<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { value: V; label: string; help?: string }[]; onChange: (value: V) => void }) {
  const help = options.find((o) => o.value === value)?.help
  return (
    <section className="labiia-ai-spec-section">
      <div className="lex-field">
        <span className="lex-label">{label}</span>
        <SegmentedControl value={value} label={label} onChange={(v) => onChange(v as V)} options={options.map((o) => ({ value: o.value, label: o.label }))} />
      </div>
      {help && <p className="labiia-ai-muted" aria-live="polite">{help}</p>}
    </section>
  )
}

/** An optional text of one method only, with what it is for. */
export function OptionalText({ label, placeholder, help, value, onChange }: { label: string; placeholder: string; help: string; value: string; onChange: (value: string) => void }) {
  return (
    <section className="labiia-ai-spec-section">
      <label className="lex-field">
        <span className="lex-label">{label}</span>
        <textarea rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      </label>
      <p className="labiia-ai-muted">{help}</p>
    </section>
  )
}

/** The research question field. A method that asks its question in a way of
 *  its own gives an example and a help line. */
export function QuestionField({ value, onChange, placeholder, help }: { value: string; onChange: (value: string) => void; placeholder?: string; help?: string }) {
  const { t } = useTranslation()
  return (
    <section className="labiia-ai-spec-section">
      <label className="lex-field">
        <span className="lex-label">{t('labiia.ai.spec.question')}</span>
        <textarea rows={3} value={value} placeholder={placeholder ?? t('labiia.ai.spec.questionPlaceholder')} onChange={(e) => onChange(e.target.value)} />
      </label>
      {help && <p className="labiia-ai-muted">{help}</p>}
    </section>
  )
}
