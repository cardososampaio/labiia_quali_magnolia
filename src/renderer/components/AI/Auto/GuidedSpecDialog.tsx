/**
 * The settings screen of every analysis the program leads step by step
 * (thematic analysis, grounded theory, discourse analysis): the research
 * question, the corpus, the researcher's context (free text or an
 * attachment, read by `readContextFile`), the method's own choices, the
 * service and model, the model of the independent evaluators (on by default,
 * as the main model at high effort) and the anonymisation box.
 *
 * Each method gives its texts, its choices and its estimate; what is sent,
 * masked, previewed and warned about is the same for all of them.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../../models/types'
import { emptyDocumentFilter } from '../../DocumentSelector/DocumentSelector'
import { corpusFiles, type AtrFile, type AtrManifest, type GuidedSpec } from '../../../labiia/ai/atr-corpus'
import { atrAnonymizeCalls } from '../../../labiia/ai/atr-run'
import { analysisLanguage } from '../../../labiia/ai/analysis-language'
import { CONTEXT_ACCEPT, readContextFile } from '../../../labiia/ai/context-attachment'
import type { GuidedEstimate } from '../../../labiia/ai/method-run'
import { atrOutgoing } from '../../../labiia/ai/outgoing'
import { atrDocuments, guidedSize, METHOD_REPLY_TOKENS_MAX, roughTokens } from '../../../labiia/ai/send-preview'
import { runBlockers, startRun, usesConnectedApp, type AnalysisSpec } from '../../../labiia/ai/start-run'
import type { AnalysisKind, ModelConfig } from '../../../labiia/ai/types'
import { projectMasker } from '../../../labiia/redaction'
import { useAiStore } from '../../../stores/ai-store'
import { ModelPicker } from './ModelPicker'
import { RunWarningDialog } from './RunWarningDialog'
import { SendPreviewDialog } from './SendPreviewDialog'
import { AnonymizeBox, CorpusPicker, QuestionField, RunBar, SpecFrame, filteredAnswers, filteredDocuments, useRunFlow, useSpecContext, useWithheld, type CorpusChoice, type StartFn } from './spec-common'

/** What a settings screen receives. */
export interface GuidedSpecProps<S extends GuidedSpec> {
  onClose: () => void
  /** The project as the analyses read it; built from the open project when not given. */
  data?: AnalysisInitData
  /** Starts the analysis; `startRun` when not given. */
  onStart?: StartFn
  initial?: Partial<S>
}

/** What each method adds. */
export interface GuidedMethod<S extends GuidedSpec> {
  kind: Exclude<AnalysisKind, 'ac'>
  title: string
  intro: string
  question?: { placeholder: string; help: string }
  /** The method's own choices, as they go in the settings. */
  own: Omit<S, keyof GuidedSpec>
  /** The choices that change the size of the run, to size it again only with them. */
  sizedBy: string
  estimate: (spec: Partial<Pick<GuidedSpec, 'main'>>, corpus: { files: AtrFile[]; manifest: AtrManifest }) => GuidedEstimate
  /** Fields of the method's own choices. */
  choices: ReactNode
  /** What the independent evaluators do. None: the method has no evaluators,
   *  so nothing about them is shown or sent. */
  evaluatorsHelp?: string
  /** Free text of the method's own, as it is sent, for "what will be sent". */
  ownTexts?: (sent: S) => { title: string; text: string }[]
}

export function GuidedSpecDialog<S extends GuidedSpec>({ onClose, data: dataProp, onStart, initial, method }: GuidedSpecProps<S> & { method: GuidedMethod<S> }) {
  const { t } = useTranslation()
  const ctx = useSpecContext(dataProp)
  const { data } = ctx
  const evaluators = method.evaluatorsHelp !== undefined
  const [question, setQuestion] = useState(initial?.question ?? '')
  const [corpus, setCorpus] = useState<CorpusChoice>({
    source: initial?.source ?? 'documents',
    codes: initial?.codes ?? [],
    includeSubcodes: initial?.includeSubcodes ?? true,
    docFilter: emptyDocumentFilter()
  })
  const [context, setContext] = useState(initial?.context ?? '')
  const [contextFile, setContextFile] = useState<GuidedSpec['contextFile']>(initial?.contextFile)
  const [attachError, setAttachError] = useState<string | null>(null)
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
  /** The settings without the model, which the corpus does not depend on. */
  const written = {
    question,
    source: corpus.source,
    documents,
    codes: corpus.source === 'codes' ? corpus.codes : [],
    includeSubcodes: corpus.includeSubcodes,
    ...(context.trim() ? { context } : {}),
    ...(contextFile ? { contextFile } : {}),
    ...method.own
  }
  const spec = main ? ({ ...written, main, ...(evaluators && useSecondary && secondary?.model.trim() ? { secondary } : {}), anonymize } as unknown as S) : null
  const outgoing = useMemo(() => {
    // The corpus depends only on these fields of the settings.
    const probe = { source: corpus.source, documents, codes: corpus.codes, includeSubcodes: corpus.includeSubcodes } as GuidedSpec
    return atrOutgoing(scoped, probe, analysisLanguage(), projectMasker())
  }, [scoped, corpus.source, documents, corpus.codes, corpus.includeSubcodes])
  const { estimate, sizedBy } = method
  // The estimate depends on the method's choices only through `sizedBy`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const size = useMemo(() => estimate(main ? { main } : {}, outgoing.corpus), [outgoing, main, sizedBy])
  const files = corpusFiles(outgoing.corpus.files).length
  const withheld = useWithheld(outgoing)
  const [preview, setPreview] = useState(false)
  const appsAllowed = useAiStore((s) => s.appsAllowed)
  const anonymizeCalls = (): number => (anonymize && main ? atrAnonymizeCalls(outgoing.corpus, main) : 0)

  const flow = useRunFlow(method.kind, onStart ?? ((kind, s) => startRun(kind, s, scoped)), onClose)
  const beside = ctx.alongside(main, evaluators && useSecondary ? secondary : null)
  const blockers = runBlockers({
    anyConnected: ctx.anyConnected,
    main,
    secondaryMissing: evaluators && useSecondary && !secondary?.model.trim(),
    question,
    corpusEmpty: files === 0,
    tooMany: beside.tooMany,
    appBusy: beside.appBusy,
    saved: ctx.saved,
    appNotAllowed: usesConnectedApp(main, evaluators && useSecondary ? secondary : null) && !appsAllowed
  })

  const attach = async (file: File | undefined): Promise<void> => {
    setAttachError(null)
    if (!file) return
    const read = await readContextFile(file)
    if ('errorKey' in read) return setAttachError(t(read.errorKey))
    setContextFile(read)
  }

  /** Built only while open: the same material and settings a start would send. */
  const previewDialog = (): ReactNode => {
    const out = atrOutgoing(scoped, written as unknown as S, analysisLanguage(), projectMasker())
    const sent = out.spec
    const material = atrDocuments(out)
    const instructions = [
      { title: t('labiia.ai.spec.question'), text: sent.question },
      ...(sent.context ? [{ title: t('labiia.ai.spec.context'), text: sent.context }] : []),
      ...(sent.contextFile ? [{ title: t('labiia.ai.spec.attached', { name: sent.contextFile.name }), text: sent.contextFile.text }] : []),
      ...(method.ownTexts?.(sent) ?? [])
    ]
    return (
      <SendPreviewDialog
        instructions={instructions}
        instructionsNote={t('labiia.ai.preview.atrNote')}
        documents={material}
        size={guidedSize({
          material: material.reduce((n, d) => n + roughTokens(d.text), 0),
          researcher: roughTokens(instructions.map((i) => i.text).join('\n')),
          reads: size.reads,
          replyMax: METHOD_REPLY_TOKENS_MAX,
          ...(size.carried ? { carried: size.carried } : {}),
          calls: size.calls,
          callsMax: size.callsMax,
          anonymize: anonymizeCalls()
        })}
        anonymize={anonymize}
        withheld={withheld}
        onClose={() => setPreview(false)}
      />
    )
  }

  return (
    <SpecFrame title={method.title} intro={method.intro} onClose={onClose}>
      <QuestionField value={question} onChange={setQuestion} {...method.question} />
      <CorpusPicker
        data={data}
        value={corpus}
        onChange={(change) => setCorpus((c) => ({ ...c, ...change }))}
        summary={<>{t('labiia.ai.spec.corpusDocuments', { count: files })} · {t('labiia.ai.spec.aboutWords', { count: size.words })}</>}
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
      {method.choices}
      <section className="labiia-ai-spec-section">
        <span className="lex-section-title">{t('labiia.ai.spec.model')}</span>
        {/* A first run at high effort gives a result in reasonable time;
            extra high can take several times longer. */}
        <ModelPicker analysis value={main} onChange={setMain} defaultEffort="high" />
        {evaluators && (
          <>
            <label className="lex-field-check">
              <input type="checkbox" checked={useSecondary} onChange={(e) => setUseSecondary(e.target.checked)} />
              <span>{t('labiia.ai.spec.secondaryUse')}</span>
            </label>
            <p className="labiia-ai-muted">{method.evaluatorsHelp}</p>
            {/* Shown once the main model is known, so the picker starts from it
                and does not fill in a model of its own first. */}
            {useSecondary && main?.model.trim() && <ModelPicker analysis value={secondary} onChange={setSecondary} label={t('labiia.ai.spec.secondaryTitle')} />}
          </>
        )}
      </section>
      <AnonymizeBox checked={anonymize} onChange={setAnonymize} />
      {withheld.map((line) => (
        <p key={line} className="labiia-ai-note" data-testid="withheld">{line}</p>
      ))}
      <RunBar blockers={blockers} shared={beside.tooMany ? null : beside.shared} error={flow.error} starting={flow.stage === 'starting'} onCancel={onClose} onRun={() => spec && flow.begin(spec as unknown as AnalysisSpec)} onPreview={() => setPreview(true)} />
      {preview && previewDialog()}
      {flow.stage === 'warning' && main && (
        <RunWarningDialog guided words={size.words} calls={size.calls} callsMax={size.callsMax} minutes={size.minutes} service={main.service} model={main.model} anonymizeCalls={anonymizeCalls()} onRun={flow.confirmWarning} onBack={flow.back} />
      )}
      {flow.notice}
    </SpecFrame>
  )
}
