/**
 * The settings of a thematic analysis (ATR skill, F0 to F6, Autonomous
 * route): the research question, the corpus, the researcher's context
 * (free text or an attachment, read by `readContextFile`), the
 * depth, the service and model, the model of the independent evaluators
 * (on by default, as the main model at high effort) and the anonymisation box.
 */
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../../models/types'
import { emptyDocumentFilter } from '../../DocumentSelector/DocumentSelector'
import { SegmentedControl } from '../../Analysis/SegmentedControl'
import { buildAtrCorpus, corpusFiles, type AtrSpec } from '../../../labiia/ai/atr-corpus'
import { atrAnonymizeCalls, estimateAtr } from '../../../labiia/ai/atr-run'
import { runBlockers, startRun } from '../../../labiia/ai/start-run'
import type { ModelConfig } from '../../../labiia/ai/types'
import { ModelPicker } from './ModelPicker'
import { RunWarningDialog } from './RunWarningDialog'
import { AnonymizeBox, CorpusPicker, QuestionField, RunBar, SpecFrame, filteredAnswers, filteredDocuments, useRunFlow, useSpecContext, type CorpusChoice, type StartFn } from './spec-common'

import { CONTEXT_ACCEPT, readContextFile } from '../../../labiia/ai/context-attachment'

interface Props {
  onClose: () => void
  /** The project as the analyses read it; built from the open project when not given. */
  data?: AnalysisInitData
  /** Starts the analysis; `startRun` when not given. */
  onStart?: StartFn
  initial?: Partial<AtrSpec>
}

export function AtrSpecDialog({ onClose, data: dataProp, onStart, initial }: Props) {
  const { t } = useTranslation()
  const ctx = useSpecContext(dataProp)
  const { data } = ctx
  const [question, setQuestion] = useState(initial?.question ?? '')
  const [corpus, setCorpus] = useState<CorpusChoice>({
    source: initial?.source ?? 'documents',
    codes: initial?.codes ?? [],
    includeSubcodes: initial?.includeSubcodes ?? true,
    docFilter: emptyDocumentFilter()
  })
  const [context, setContext] = useState(initial?.context ?? '')
  const [contextFile, setContextFile] = useState<AtrSpec['contextFile']>(initial?.contextFile)
  const [attachError, setAttachError] = useState<string | null>(null)
  const [depth, setDepth] = useState<AtrSpec['depth']>(initial?.depth ?? 'essencial')
  const [main, setMain] = useState<ModelConfig | null>(initial?.main ?? null)
  // The evaluators' model is on by default: the main analyst keeps its
  // effort, and the independent evaluators run faster at high effort. Settings
  // reopened from a run that had it off keep it off.
  const [useSecondary, setUseSecondary] = useState(initial?.secondary ? true : !initial?.main)
  const [chosenSecondary, setSecondary] = useState<ModelConfig | null>(initial?.secondary ?? null)
  const [anonymize, setAnonymize] = useState(initial?.anonymize ?? false)
  const fileInput = useRef<HTMLInputElement>(null)

  // Until the researcher picks one, the evaluators' model is the main one at
  // high effort, and follows a change of the main model. The researcher may
  // lower it, for a faster and cheaper run, or pick another model, for a more
  // independent evaluation.
  const secondary: ModelConfig | null = chosenSecondary ?? (main ? { ...main, effort: 'high' } : null)

  const documents = useMemo(() => filteredDocuments(data, corpus.docFilter), [data, corpus.docFilter])
  const scoped = useMemo(() => filteredAnswers(data, corpus.docFilter), [data, corpus.docFilter])
  const spec: AtrSpec | null = main
    ? {
        question,
        source: corpus.source,
        documents,
        codes: corpus.source === 'codes' ? corpus.codes : [],
        includeSubcodes: corpus.includeSubcodes,
        ...(context.trim() ? { context } : {}),
        ...(contextFile ? { contextFile } : {}),
        depth,
        main,
        ...(useSecondary && secondary?.model.trim() ? { secondary } : {}),
        anonymize
      }
    : null
  const sizing = useMemo(() => {
    // The corpus and the estimate depend only on these fields of the settings.
    const probe = { source: corpus.source, documents, codes: corpus.codes, includeSubcodes: corpus.includeSubcodes, depth } as AtrSpec
    const built = buildAtrCorpus(scoped, probe)
    const files = corpusFiles(built.files)
    return { files: files.length, built, ...estimateAtr({ depth, ...(main ? { main } : {}) }, built) }
  }, [scoped, corpus.source, documents, corpus.codes, corpus.includeSubcodes, depth, main])

  const flow = useRunFlow('atr', onStart ?? ((kind, s) => startRun(kind, s, scoped)), onClose)
  const blockers = runBlockers({
    anyConnected: ctx.anyConnected,
    main,
    secondaryMissing: useSecondary && !secondary?.model.trim(),
    question,
    corpusEmpty: sizing.files === 0,
    running: ctx.running,
    saved: ctx.saved
  })

  const attach = async (file: File | undefined): Promise<void> => {
    setAttachError(null)
    if (!file) return
    const read = await readContextFile(file)
    if ('errorKey' in read) return setAttachError(t(read.errorKey))
    setContextFile(read)
  }

  return (
    <SpecFrame title={t('labiia.ai.spec.atrTitle')} intro={t('labiia.ai.spec.atrIntro')} onClose={onClose}>
      <QuestionField value={question} onChange={setQuestion} />
      <CorpusPicker
        data={data}
        value={corpus}
        onChange={(change) => setCorpus((c) => ({ ...c, ...change }))}
        summary={<>{t('labiia.ai.spec.corpusDocuments', { count: sizing.files })} · {t('labiia.ai.spec.aboutWords', { count: sizing.words })}</>}
      />
      <section className="labiia-ai-spec-section">
        <label className="lex-field">
          <span className="lex-label">{t('labiia.ai.spec.context')}</span>
          <textarea rows={3} value={context} placeholder={t('labiia.ai.spec.contextPlaceholder')} onChange={(e) => setContext(e.target.value)} />
        </label>
        <div className="labiia-ai-row">
          <input
            ref={fileInput}
            type="file"
            accept={CONTEXT_ACCEPT}
            hidden
            onChange={(e) => {
              void attach(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <button className="secondary lex-small-btn" onClick={() => fileInput.current?.click()}>{t('labiia.ai.spec.attach')}</button>
          {contextFile && (
            <>
              <span className="labiia-ai-muted">{t('labiia.ai.spec.attached', { name: contextFile.name })}</span>
              <button className="lex-chip-x" title={t('labiia.ai.spec.removeAttachment')} onClick={() => setContextFile(undefined)}>×</button>
            </>
          )}
        </div>
        {attachError && <p className="labiia-ai-error">{attachError}</p>}
      </section>
      <section className="labiia-ai-spec-section">
        <div className="lex-field">
          <span className="lex-label">{t('labiia.ai.spec.depth')}</span>
          <SegmentedControl
            value={depth}
            label={t('labiia.ai.spec.depth')}
            onChange={(v) => setDepth(v as AtrSpec['depth'])}
            options={[
              { value: 'essencial', label: t('labiia.ai.spec.depthEssential') },
              { value: 'aprofundada', label: t('labiia.ai.spec.depthDeep') }
            ]}
          />
        </div>
      </section>
      <section className="labiia-ai-spec-section">
        <span className="lex-section-title">{t('labiia.ai.spec.model')}</span>
        {/* A first thematic run at high effort gives a result in
            reasonable time; extra high can take several times longer. */}
        <ModelPicker value={main} onChange={setMain} defaultEffort="high" />
        <label className="lex-field-check">
          <input type="checkbox" checked={useSecondary} onChange={(e) => setUseSecondary(e.target.checked)} />
          <span>{t('labiia.ai.spec.secondaryUse')}</span>
        </label>
        <p className="labiia-ai-muted">{t('labiia.ai.spec.secondaryHelp')}</p>
        {/* Shown once the main model is known, so the picker starts from it
            and does not fill in a model of its own first. */}
        {useSecondary && main?.model.trim() && <ModelPicker value={secondary} onChange={setSecondary} label={t('labiia.ai.spec.secondaryTitle')} />}
      </section>
      <AnonymizeBox checked={anonymize} onChange={setAnonymize} />
      <RunBar blockers={blockers} error={flow.error} starting={flow.stage === 'starting'} onCancel={onClose} onRun={() => spec && flow.begin(spec)} />
      {flow.stage === 'warning' && main && (
        <RunWarningDialog thematic words={sizing.words} calls={sizing.calls} callsMax={sizing.callsMax} minutes={sizing.minutes} service={main.service} model={main.model} anonymizeCalls={anonymize ? atrAnonymizeCalls(sizing.built, main) : 0} onRun={flow.confirmWarning} onBack={flow.back} />
      )}
      {flow.notice}
    </SpecFrame>
  )
}
