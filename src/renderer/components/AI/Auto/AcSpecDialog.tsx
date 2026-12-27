/**
 * The settings of a content analysis: the research question, the corpus,
 * the mode (the project's codebook, or categories built by the AI), one or
 * several categories per paragraph, the service and model and the
 * anonymisation box. The unit is always the paragraph.
 *
 * With the project's codebook:
 * - the researcher chooses the codes that become categories;
 * - a chosen code without a description has nothing to classify by, so it
 *   is listed and stays out of the run;
 * - "Rascunhar definições com a IA" asks the model for one draft per such
 *   code (its name and up to five of its passages); each draft can be
 *   approved, edited or refused, and an approved one is written to the
 *   code's description as a normal project edit, which can be undone.
 *
 * The paragraphs of Word documents are read before the counts are shown and
 * Run is offered. A document whose paragraphs cannot be told apart is
 * analysed whole, as one unit, and is named before running.
 */
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../../models/types'
import { emptyDocumentFilter } from '../../DocumentSelector/DocumentSelector'
import { SegmentedControl } from '../../Analysis/SegmentedControl'
import { ManualSelectButton } from '../../ItemPicker/ManualSelectButton'
import { useAiStore } from '../../../stores/ai-store'
import { useCodeStore } from '../../../stores/code-store'
import { acSystem, codebookFromProject } from '../../../labiia/ai/ac-codebook'
import { analysisLanguage } from '../../../labiia/ai/analysis-language'
import { acOutgoing } from '../../../labiia/ai/outgoing'
import { acDocuments, acSize, roughTokens } from '../../../labiia/ai/send-preview'
import { projectMasker } from '../../../labiia/redaction'
import { SendPreviewDialog } from './SendPreviewDialog'
import { withParagraphs } from '../../../labiia/ai/document-paragraphs'
import { draftDefinition } from '../../../labiia/ai/ac-draft'
import type { AcSpec } from '../../../labiia/ai/ac-run'
import { estimateAc } from '../../../labiia/ai/ac-units'
import { SERVICE_NAMES, isHosted } from '../../../labiia/ai/ai-connections-store'
import { acExtraCalls, runBlockers, startRun, usesConnectedApp } from '../../../labiia/ai/start-run'
import type { ModelConfig } from '../../../labiia/ai/types'
import { ModelPicker } from './ModelPicker'
import { RunWarningDialog } from './RunWarningDialog'
import { AnonymizeBox, CodeChips, CorpusPicker, QuestionField, RunBar, SpecFrame, filteredAnswers, filteredDocuments, useRunFlow, useSpecContext, useWithheld, type CorpusChoice, type StartFn } from './spec-common'

interface Props {
  onClose: () => void
  /** The project as the analyses read it; built from the open project when not given. */
  data?: AnalysisInitData
  /** Starts the analysis; `startRun` when not given. */
  onStart?: StartFn
  initial?: Partial<AcSpec>
}

type Draft = { status: 'loading' | 'ready' | 'failed' | 'rejected'; text: string }

export function AcSpecDialog({ onClose, data: dataProp, onStart, initial }: Props) {
  const { t } = useTranslation()
  const ctx = useSpecContext(dataProp)
  const [question, setQuestion] = useState(initial?.question ?? '')
  const [mode, setMode] = useState<AcSpec['mode']>(initial?.mode ?? 'project')
  const [corpus, setCorpus] = useState<CorpusChoice>({
    source: initial?.source ?? 'documents',
    codes: initial?.codes ?? [],
    includeSubcodes: initial?.includeSubcodes ?? true,
    docFilter: emptyDocumentFilter()
  })
  const [categoryCodes, setCategoryCodes] = useState<string[]>(initial?.categoryCodes ?? [])
  const [multilabel, setMultilabel] = useState(initial?.multilabel ?? false)
  const [main, setMain] = useState<ModelConfig | null>(initial?.main ?? null)
  const [anonymize, setAnonymize] = useState(initial?.anonymize ?? false)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  // Definitions approved here, until the project data shows them.
  const [approved, setApproved] = useState<Record<string, string>>({})

  const data = useMemo(() => {
    if (Object.keys(approved).length === 0) return ctx.data
    return { ...ctx.data, codes: ctx.data.codes.map((c) => (approved[c.guid] && !c.description?.trim() ? { ...c, description: approved[c.guid] } : c)) }
  }, [ctx.data, approved])

  const documents = useMemo(() => filteredDocuments(data, corpus.docFilter), [data, corpus.docFilter])
  const answers = useMemo(() => filteredAnswers(data, corpus.docFilter), [data, corpus.docFilter])
  // The same data with the paragraphs of its Word documents, once read.
  const [read, setRead] = useState<{ from: AnalysisInitData; documents: string[]; data: AnalysisInitData } | null>(null)
  useEffect(() => {
    let alive = true
    void withParagraphs(answers, documents).then((withThem) => {
      if (alive) setRead({ from: answers, documents, data: withThem })
    })
    return () => {
      alive = false
    }
  }, [answers, documents])
  const reading = read?.from !== answers || read.documents !== documents
  const scoped = reading ? answers : read.data
  const corpusCodes = corpus.source === 'codes' ? corpus.codes : []
  // The paragraphs that will be sent: one hidden whole is not among them.
  const { units, hidden, excluded } = useMemo(
    () => acOutgoing(scoped, { question: '', mode: 'ai', source: corpus.source, documents, codes: corpusCodes, includeSubcodes: corpus.includeSubcodes, categoryCodes: [] } as unknown as AcSpec, projectMasker()),
    // `corpusCodes` is derived from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scoped, corpus.source, documents, corpus.codes, corpus.includeSubcodes]
  )
  const wholeSources = useMemo(() => [...new Set(units.filter((u) => u.whole).map((u) => u.sourceGuid))], [units])
  const withheld = useWithheld({ hidden, excluded })
  const [preview, setPreview] = useState(false)
  const appsAllowed = useAiStore((s) => s.appsAllowed)
  const codebook = useMemo(
    () => (mode === 'project' ? codebookFromProject(scoped, categoryCodes) : { categories: [], missingDefinition: [] }),
    [mode, scoped, categoryCodes]
  )
  const estimate = useMemo(() => estimateAc(units), [units])
  const wholePdfs = (reading ? [] : wholeSources).map((g) => data.sources.find((s) => s.guid === g)?.name ?? g)
  const codeName = (guid: string): string => data.codes.find((c) => c.guid === guid)?.name ?? guid

  const spec: AcSpec | null = main
    ? {
        question,
        mode,
        source: corpus.source,
        documents,
        codes: corpusCodes,
        includeSubcodes: corpus.includeSubcodes,
        // Only codes with a definition become categories.
        categoryCodes: mode === 'project' ? codebook.categories.flatMap((c) => (c.codeGuid ? [c.codeGuid] : [])) : [],
        multilabel,
        main,
        anonymize
      }
    : null

  const flow = useRunFlow('ac', onStart ?? ((kind, s) => startRun(kind, s, scoped)), onClose)
  const beside = ctx.alongside(main)
  const blockers = runBlockers({
    anyConnected: ctx.anyConnected,
    main,
    question,
    corpusEmpty: units.length === 0,
    noCategories: mode === 'project' && codebook.categories.length === 0,
    tooMany: beside.tooMany,
    appBusy: beside.appBusy,
    saved: ctx.saved,
    reading,
    appNotAllowed: usesConnectedApp(main) && !appsAllowed
  })

  const missing = codebook.missingDefinition
  const toDraft = missing.filter((g) => !drafts[g] || drafts[g].status === 'failed' || drafts[g].status === 'rejected')
  const drafting = missing.some((g) => drafts[g]?.status === 'loading')

  const runDrafts = async (guids: string[], model: ModelConfig): Promise<void> => {
    setDrafts((d) => ({ ...d, ...Object.fromEntries(guids.map((g) => [g, { status: 'loading', text: '' } as Draft])) }))
    // One call per code, one after the other.
    for (const guid of guids) {
      try {
        const text = await draftDefinition(model, data, guid, question)
        setDrafts((d) => ({ ...d, [guid]: text ? { status: 'ready', text } : { status: 'failed', text: '' } }))
      } catch {
        setDrafts((d) => ({ ...d, [guid]: { status: 'failed', text: '' } }))
      }
    }
  }

  const approve = (guid: string): void => {
    const text = drafts[guid]?.text.trim()
    if (!text) return
    useCodeStore.getState().setCodeDescription(guid, text)
    setApproved((a) => ({ ...a, [guid]: text }))
    setDrafts((d) => {
      const { [guid]: _done, ...rest } = d
      return rest
    })
  }

  return (
    <SpecFrame title={t('labiia.ai.spec.acTitle')} intro={t('labiia.ai.spec.acIntro')} onClose={onClose}>
      <QuestionField value={question} onChange={setQuestion} />
      <CorpusPicker
        data={data}
        value={corpus}
        onChange={(change) => setCorpus((c) => ({ ...c, ...change }))}
        summary={reading ? t('labiia.ai.spec.blocked.reading') : <>{t('labiia.ai.spec.paragraphs', { count: units.length })} · {t('labiia.ai.spec.aboutWords', { count: estimate.words })}</>}
      />
      <p className="labiia-ai-muted">{t('labiia.ai.spec.unit')}</p>
      {wholePdfs.length > 0 && (
        <p className="labiia-ai-note" data-testid="whole-pdfs">{t('labiia.ai.spec.wholePdfs', { count: wholePdfs.length, names: wholePdfs.join(', ') })}</p>
      )}
      <section className="labiia-ai-spec-section">
        <div className="lex-grid">
          <div className="lex-field">
            <span className="lex-label">{t('labiia.ai.spec.mode')}</span>
            <SegmentedControl
              value={mode}
              label={t('labiia.ai.spec.mode')}
              onChange={(v) => setMode(v as AcSpec['mode'])}
              options={[
                { value: 'project', label: t('labiia.ai.spec.modeProject') },
                { value: 'ai', label: t('labiia.ai.spec.modeAi') }
              ]}
            />
          </div>
          <div className="lex-field">
            <span className="lex-label">{t('labiia.ai.spec.labels')}</span>
            <SegmentedControl
              value={multilabel ? 'multiple' : 'single'}
              label={t('labiia.ai.spec.labels')}
              onChange={(v) => setMultilabel(v === 'multiple')}
              options={[
                { value: 'single', label: t('labiia.ai.spec.single') },
                { value: 'multiple', label: t('labiia.ai.spec.multiple') }
              ]}
            />
          </div>
        </div>
      </section>
      {mode === 'project' && (
        <section className="labiia-ai-spec-section">
          <div className="lex-codes-head">
            <span className="lex-section-title">{t('labiia.ai.spec.categoryCodes')}</span>
            <ManualSelectButton
              kinds={['code']}
              data={data}
              title={t('labiia.ai.spec.categoryCodes')}
              label={categoryCodes.length ? t('labiia.ai.spec.changeCategories') : t('labiia.ai.spec.chooseCategories')}
              onPicked={(picked) => setCategoryCodes([...new Set([...categoryCodes, ...(picked.code ?? []).map((c) => c.guid)])])}
            />
          </div>
          <p className="labiia-ai-muted">{t('labiia.ai.spec.categoryHelp')}</p>
          <CodeChips data={data} guids={categoryCodes} onRemove={(g) => setCategoryCodes(categoryCodes.filter((x) => x !== g))} />
          {missing.length > 0 && (
            <div className="labiia-ai-missing" data-testid="missing-definitions">
              <p className="labiia-ai-warning">{t('labiia.ai.spec.missingTitle')}</p>
              <ul>
                {missing.map((guid) => {
                  const draft = drafts[guid]
                  return (
                    <li key={guid} data-code={guid}>
                      <strong>{codeName(guid)}</strong>
                      {draft?.status === 'loading' && <span className="labiia-ai-muted"> {t('labiia.ai.spec.drafting')}</span>}
                      {draft?.status === 'failed' && <span className="labiia-ai-error"> {t('labiia.ai.spec.draftFailed')}</span>}
                      {draft?.status === 'rejected' && <span className="labiia-ai-muted"> {t('labiia.ai.spec.rejected')}</span>}
                      {draft?.status === 'ready' && (
                        <div className="labiia-ai-draft">
                          <textarea
                            rows={3}
                            aria-label={codeName(guid)}
                            value={draft.text}
                            onChange={(e) => setDrafts((d) => ({ ...d, [guid]: { status: 'ready', text: e.target.value } }))}
                          />
                          <div className="labiia-ai-row">
                            <button className="primary" disabled={!draft.text.trim()} onClick={() => approve(guid)}>{t('labiia.ai.spec.approve')}</button>
                            <button onClick={() => setDrafts((d) => ({ ...d, [guid]: { status: 'rejected', text: '' } }))}>{t('labiia.ai.spec.reject')}</button>
                          </div>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
              {/* A draft is a single answer, which only a model called directly gives. */}
              {main && isHosted(main.service) ? (
                <p className="labiia-ai-muted">{t('labiia.ai.apps.noDraft', { service: SERVICE_NAMES[main.service] })}</p>
              ) : <div className="labiia-ai-row">
                <button
                  disabled={!main?.model.trim() || toDraft.length === 0 || drafting}
                  onClick={() => {
                    if (!main) return
                    const model = main
                    void flow.askFirstSend(model.service, () => void runDrafts(toDraft, model))
                  }}
                >
                  {t('labiia.ai.spec.draft')}
                </button>
              </div>}
              <p className="labiia-ai-muted">{t('labiia.ai.spec.draftHelp')}</p>
            </div>
          )}
        </section>
      )}
      <section className="labiia-ai-spec-section">
        <span className="lex-section-title">{t('labiia.ai.spec.model')}</span>
        <ModelPicker analysis value={main} onChange={setMain} />
      </section>
      <AnonymizeBox checked={anonymize} onChange={setAnonymize} />
      {withheld.map((line) => (
        <p key={line} className="labiia-ai-note" data-testid="withheld">{line}</p>
      ))}
      <RunBar blockers={blockers} shared={beside.tooMany ? null : beside.shared} error={flow.error} starting={flow.stage === 'starting'} onCancel={onClose} onRun={() => spec && flow.begin(spec)} onPreview={() => setPreview(true)} />
      {preview && (() => {
        const language = analysisLanguage()
        const draft = { question, mode, source: corpus.source, documents, codes: corpusCodes, includeSubcodes: corpus.includeSubcodes, categoryCodes: mode === 'project' ? codebook.categories.flatMap((c) => (c.codeGuid ? [c.codeGuid] : [])) : [], multilabel, anonymize } as unknown as AcSpec
        const out = acOutgoing(scoped, draft, projectMasker())
        const sent = acDocuments(out)
        const system = acSystem(out.categories, multilabel, out.spec.question, language)
        return (
          <SendPreviewDialog
            instructions={[{ title: t('labiia.ai.preview.system'), text: system }]}
            instructionsNote={t(mode === 'project' ? 'labiia.ai.preview.acNote' : 'labiia.ai.preview.acNoteAi')}
            documents={sent}
            size={acSize({ material: sent.reduce((n, d) => n + roughTokens(d.text), 0), instructions: roughTokens(system), paragraphs: out.units.length, extra: acExtraCalls({ ...draft, main: main as ModelConfig }, out.units, out.categories) })}
            anonymize={anonymize}
            withheld={withheld}
            onClose={() => setPreview(false)}
          />
        )
      })()}
      {flow.stage === 'warning' && main && spec && (
        <RunWarningDialog
          words={estimate.words}
          calls={estimate.calls}
          service={main.service}
          model={main.model}
          ac={{ paragraphs: units.length, proposals: estimate.proposals, extra: acExtraCalls(spec, units, codebook.categories) }}
          wholePdfs={wholePdfs}
          onRun={flow.confirmWarning}
          onBack={flow.back}
        />
      )}
      {flow.notice}
    </SpecFrame>
  )
}
