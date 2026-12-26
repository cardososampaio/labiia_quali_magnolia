/**
 * One lexical analysis in a tab: which documents, which language, the
 * test's settings, and Run. Shared by all the tests; what differs
 * between them (settings, engine, result view) comes from the catalog.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AnalysisInitData } from '../../models/types'
import { Icon, faChevronDown, faChevronRight, faExclamationTriangle } from '../Icon'
import { DocumentSelector, emptyDocumentFilter, type DocumentFilterState } from '../DocumentSelector/DocumentSelector'
import { applySurveyCellScope, cellScopeOf, filteredSourcesOf } from '../Analysis/analysis-helpers'
import { useLiveAnalysisData } from '../Analysis/use-live-analysis-data'
import { SegmentedControl } from '../Analysis/SegmentedControl'
import { EditableTitleSuffix } from '../EditableTitleSuffix'
import { renameSavedAnalysis } from '../../utils/rename-saved-analysis'
import { generateGuid } from '../../utils/guid'
import { useToolDirtyState } from '../../hooks/use-tool-dirty-state'
import { useRegisterToolSave } from '../../hooks/use-register-tool-save'
import { t } from '../../i18n'
import {
  CORPUS_LANGUAGES,
  defaultParams,
  lexicalToolType,
  newCorpusLanguage,
  type CorpusLanguage,
  type LexicalParam,
  type LexicalParamValue,
  type LexicalTestDef
} from './lexical-catalog'
import {
  caseInDocumentUnits,
  caseUnits,
  codeUnits,
  documentUnits,
  leftOutBySpeech,
  lexicalUnitOf,
  lexicalUnitOptions,
  readingSignature,
  rowsWithoutText,
  tableUnitFor,
  unitsSignature,
  type LexicalSource,
  type LexicalUnit,
  type SavedLexicalUnit,
  type TableUnits
} from './lexical-units'
import { buildUnits, speakerMarks } from '../../labiia/units'
import { toIramuteq } from '../../labiia/tabular-import/iramuteq-export'
import { canEditProject } from '../../labiia/tabular-import/attributes'
import { useLabiiaState } from '../../labiia/state/store'
import { editLabiia } from '../../labiia/state/edit'
import type { LexicalUnitOfTable } from '../../labiia/state/model'
import { ManualSelectButton } from '../ItemPicker/ManualSelectButton'
import { RStatusPanel } from './RStatusPanel'
import { LexicalResultView, RunProgressNotice, runErrorText, type StoredLexicalResult } from './LexicalResultView'
import { useLexicalRStore } from './lexical-r-store'
import { CONNECTED_TESTS } from './lexical-catalog'
import type { LexicalRunProgress, PreparationTable } from '../../models/lexical-api'
import { CorpusPreparationDialog } from './CorpusPreparationDialog'
import { preparationActive, setCorpusPreparation, useCorpusPreparation } from '../../labiia/corpus-prep-store'
import { DiagnosticsButton } from '../../labiia/Diagnostics'
// labiia_quali: an analysis (and its corpus) with the sensitive passages and terms left out.
import { askMask, localSnapshot, withDecision } from '../../labiia/redaction/ask'
import { OutputMask } from '../../labiia/redaction/output'
import { useHasMarks } from '../../labiia/redaction/SensitiveCode'
// labiia_quali: the analysis that compares the groups of an attribute.
import { GROUP_BY } from '../../labiia/lexical/group-by'
import { GroupChoice } from '../../labiia/lexical/GroupChoice'
import { groupsOfTexts, maskedGroups, placeOfGroup, wordInTexts } from '../../labiia/lexical/text-groups'
import './Lexical.css'

export interface LexicalSavedConfig {
  docFilter: DocumentFilterState
  source: LexicalSource
  /** A text per row or per case, when `source` is 'documents'; absent means per document. */
  unit?: SavedLexicalUnit
  /** Only what participants say is read. Absent means everything. */
  participantsOnly?: boolean
  /** Speaker labels and timestamps are left out. Absent means they are read. */
  ignoreLabels?: boolean
  /** With a text per document, what each spreadsheet was: a text per row or one
   *  text. Absent in a saved analysis means one text each. */
  tableUnits?: TableUnits
  /** "Codes" source: the chosen codes and whether their subcodes count. */
  codeGuids?: string[]
  includeSubcodes?: boolean
  language: CorpusLanguage
  params: Record<string, LexicalParamValue>
  /** Whether this analysis uses the project's corpus preparation (when the project has one). */
  usePreparation?: boolean
  result?: StoredLexicalResult
  guid: string
  name: string
}

interface Props {
  test: LexicalTestDef
  data: AnalysisInitData
  savedConfig?: Partial<LexicalSavedConfig>
  inTab?: {
    onClose: () => void
    onSaved: (savedGuid: string, name: string) => void
    onDirtyChange?: (dirty: boolean) => void
    tabId?: string
  }
}


/** Failures that come from the program or R rather than from the chosen
 *  texts or settings: those messages offer the program's diagnostics. */
function needsDiagnostics(error: string): boolean {
  return ['failed', 'r-failed', 'r-not-found', 'r-timeout'].includes(error) || error.startsWith('helper-')
}

export function LexicalAnalysisTab({ test, data: propData, savedConfig, inTab }: Props) {
  const live = useLiveAnalysisData()
  const data = useMemo(() => ({ ...propData, ...live }), [propData, live])

  const [docFilter, setDocFilter] = useState<DocumentFilterState>(savedConfig?.docFilter ?? emptyDocumentFilter())
  const [docSectionOpen, setDocSectionOpen] = useState(!savedConfig?.guid)
  const [source, setSource] = useState<LexicalSource>(savedConfig?.source ?? 'documents')
  const [savedUnit, setSavedUnit] = useState<SavedLexicalUnit | undefined>(savedConfig?.unit)
  const [tableUnits, setTableUnits] = useState<TableUnits | undefined>(savedConfig?.tableUnits)
  const [participantsOnly, setParticipantsOnly] = useState(savedConfig?.participantsOnly ?? false)
  const [ignoreLabels, setIgnoreLabels] = useState(savedConfig?.ignoreLabels ?? false)
  const reading = useMemo(() => ({ participantsOnly, ignoreLabels }), [participantsOnly, ignoreLabels])
  const projectTables = useLabiiaState((s) => s.data.tables)
  const [exported, setExported] = useState<{ units: unknown; path?: string; error?: string } | null>(null)
  const [codeGuids, setCodeGuids] = useState<string[]>(savedConfig?.codeGuids ?? [])
  const [includeSubcodes, setIncludeSubcodes] = useState(savedConfig?.includeSubcodes ?? true)
  const [language, setLanguage] = useState<CorpusLanguage>(savedConfig?.language ?? newCorpusLanguage())
  const [params, setParams] = useState(() => defaultParams(test, savedConfig?.params))
  const [usePreparation, setUsePreparation] = useState(savedConfig?.usePreparation ?? true)
  const [showPreparation, setShowPreparation] = useState(false)
  const preparation = useCorpusPreparation()
  // The project's preparation applies unless this analysis turned it off.
  const prepApplies = usePreparation && preparationActive(preparation)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [analysisGuid] = useState(savedConfig?.guid ?? generateGuid())
  const [analysisName, setAnalysisName] = useState(savedConfig?.name ?? '')
  const [showSaveDialog, setShowSaveDialog] = useState(false)
  const isExisting = !!savedConfig?.guid
  const [result, setResult] = useState<StoredLexicalResult | undefined>(savedConfig?.result)
  const [running, setRunning] = useState<string | null>(null)
  const [progress, setProgress] = useState<LexicalRunProgress | null>(null)
  const [runError, setRunError] = useState<{ text: string; detail?: string; diagnose?: boolean } | null>(null)
  const runIdRef = useRef<string | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const scrollToResult = useRef(false)
  const connected = CONNECTED_TESTS.has(test.id)

  // The result's run time stands for the result in dirty tracking (comparing images would be slow).
  const currentConfig = useMemo(() => ({ docFilter, source, unit: savedUnit, tableUnits, participantsOnly, ignoreLabels, codeGuids, includeSubcodes, language, params, usePreparation, ranAt: resultStamp(result) }), [docFilter, source, savedUnit, tableUnits, participantsOnly, ignoreLabels, codeGuids, includeSubcodes, language, params, usePreparation, result])
  const initialBaseline = useMemo(() => ({
    docFilter: savedConfig?.docFilter ?? emptyDocumentFilter(),
    source: (savedConfig?.source ?? 'documents') as LexicalSource,
    unit: savedConfig?.unit,
    tableUnits: savedConfig?.tableUnits,
    participantsOnly: savedConfig?.participantsOnly ?? false,
    ignoreLabels: savedConfig?.ignoreLabels ?? false,
    codeGuids: savedConfig?.codeGuids ?? [],
    includeSubcodes: savedConfig?.includeSubcodes ?? true,
    language: savedConfig?.language ?? newCorpusLanguage(),
    params: defaultParams(test, savedConfig?.params),
    usePreparation: savedConfig?.usePreparation ?? true,
    ranAt: resultStamp(savedConfig?.result)
  // The baseline is what the tab opened with, so it is computed once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])
  const { dirty, baseline, setBaseline } = useToolDirtyState(currentConfig, initialBaseline, inTab)

  const handleDiscard = useCallback(() => {
    setDocFilter(baseline.docFilter)
    setSource(baseline.source)
    setSavedUnit(baseline.unit)
    setTableUnits(baseline.tableUnits)
    setParticipantsOnly(baseline.participantsOnly)
    setIgnoreLabels(baseline.ignoreLabels)
    setCodeGuids(baseline.codeGuids)
    setIncludeSubcodes(baseline.includeSubcodes)
    setLanguage(baseline.language)
    setParams(baseline.params)
    setUsePreparation(baseline.usePreparation)
    setResult(savedConfig?.result)
  // Discarding goes back to the saved result the tab opened with.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseline])

  const filteredSourceGuids = useMemo(() => filteredSourcesOf(data, docFilter), [data, docFilter])
  // labiia_quali: the person may run the analysis with what is marked left out.
  const marked = useHasMarks()
  const redaction = useLabiiaState((s) => s.data.redaction)
  const [maskRun, setMaskRun] = useState(!!savedConfig?.result?.read?.masked)
  const [runMask, setRunMask] = useState<OutputMask | null>(null)
  useEffect(() => {
    let current = true
    setRunMask(null)
    if (maskRun && marked) void localSnapshot().then((snapshot) => { if (current && snapshot) setRunMask(new OutputMask(snapshot)) })
    return () => { current = false }
  }, [maskRun, marked, redaction, data])
  const masking = maskRun && marked
  // A characteristic of respondents (or questions) keeps only their answers, not the whole survey.
  const unmasked = useMemo(() => applySurveyCellScope(data, docFilter), [data, docFilter])
  const scoped = useMemo(() => (runMask ? runMask.data(unmasked, 'empty') : unmasked), [unmasked, runMask])
  const unit = lexicalUnitOf(source, savedUnit)

  // The spreadsheets among the chosen documents, and what each is here.
  const sheets = useMemo(() => {
    const chosen = new Set(filteredSourceGuids)
    return data.sources.filter((s) => s.sourceType === 'survey' && chosen.has(s.guid))
  }, [data.sources, filteredSourceGuids])
  const unitOfSheet = useCallback(
    (guid: string) => tableUnitFor(guid, { saved: isExisting, tableUnits }, projectTables),
    [isExisting, tableUnits, projectTables]
  )
  // Kept as one string so the texts are only built again when a choice changes.
  const byRowKey = unit === 'code' || unit === 'case' || unit === 'case-in-document'
    ? ''
    : sheets.filter((s) => unit === 'respondent' || unitOfSheet(s.guid) === 'row').map((s) => s.guid).join('|')
  const rowSources = useMemo(() => new Set(byRowKey ? byRowKey.split('|') : []), [byRowKey])

  const codeTexts = useMemo(
    () => (unit === 'code' ? codeUnits(scoped, filteredSourceGuids, codeGuids, includeSubcodes, reading) : null),
    [unit, scoped, filteredSourceGuids, codeGuids, includeSubcodes, reading]
  )
  const otherTexts = useMemo(() => {
    if (unit === 'code') return null
    if (unit === 'case') return caseUnits(scoped, filteredSourceGuids, reading)
    if (unit === 'case-in-document') return caseInDocumentUnits(scoped, filteredSourceGuids, reading)
    return documentUnits(scoped, filteredSourceGuids, rowSources, reading)
  }, [unit, scoped, filteredSourceGuids, rowSources, reading])
  const units = (codeTexts ?? otherTexts!).units
  // Documents that reading only participants leaves out whole: said, never silently.
  const leftOut = useMemo(
    () => (participantsOnly ? leftOutBySpeech(scoped, filteredSourceGuids) : null),
    [participantsOnly, scoped, filteredSourceGuids]
  )
  // What holds no text only matters when texts aren't gathered by code.
  const skipped = useMemo(
    () => (otherTexts?.skipped ?? []).filter((s) => !leftOut?.noSpeakers.has(s.id) && !leftOut?.noParticipants.has(s.id)),
    [otherTexts, leftOut]
  )
  const ofCases = unit === 'case' || unit === 'case-in-document'
  const hasCases = !!data.labiia?.cases.length
  // Told from the whole documents, once for each text.
  const hasConversation = useMemo(() => {
    const chosen = new Set(filteredSourceGuids)
    return data.sources.some((s) => chosen.has(s.guid) && speakerMarks(data, s) !== null)
  }, [data, filteredSourceGuids])
  const emptyRows = useMemo(
    () => (rowSources.size ? rowsWithoutText(data, scoped, docFilter, rowSources, units) : 0),
    [data, scoped, docFilter, rowSources, units]
  )
  const wordEstimate = useMemo(() => units.reduce((n, u) => n + countWords(u.text), 0), [units])

  // labiia_quali: the groups compared, by the attribute chosen.
  const comparesGroups = test.id === 'group-vocabulary'
  const textIds = useMemo(() => (comparesGroups ? units.map((u) => u.id) : []), [comparesGroups, units])
  const groupBy = String(params[GROUP_BY] ?? '')
  const groups = useMemo(() => {
    if (!comparesGroups || !groupBy) return null
    // Split by the real values, and only then masked: masked first, two groups could become one.
    const real = groupsOfTexts(unmasked, textIds, groupBy)
    return runMask ? maskedGroups(real, runMask.free) : real
  }, [comparesGroups, groupBy, unmasked, runMask, textIds])

  // What a result depends on: which documents, the language, the settings and the corpus preparation.
  // Variables and dates change CHD profiles and timelines: a change marks the result as outdated.
  // Without a preparation the signature is as before, so earlier results do not look outdated.
  const runSignature = useMemo(
    () => JSON.stringify({ docs: unitsSignature(units), language, params, ...(prepApplies ? { preparation } : {}), ...readingSignature(reading, units), ...(groups ? { groups } : {}) }),
    [units, language, params, prepApplies, preparation, reading, groups]
  )

  const rStatus = useLexicalRStore((s) => s.status)
  const rPackages = useLexicalRStore((s) => s.packages)
  const rReady = test.engine !== 'r' || (rStatus?.found === true && test.rPackages.every((p) => rPackages[p] === true))
  const canRun = connected && !running && units.length > 0 && rReady && (!masking || !!runMask) && (!comparesGroups || (groups?.names.length ?? 0) >= 2) // labiia_quali

  useEffect(() => window.api.lexical.onRunProgress((p) => {
    if (p.runId === runIdRef.current) setProgress(p)
  }), [])

  const handleRun = useCallback(async () => {
    const runId = generateGuid()
    runIdRef.current = runId
    setRunning(runId)
    setProgress(null)
    setRunError(null)
    try {
      // The project's choices become a table of replacements for these texts (plurals are found in them).
      let table: PreparationTable | undefined
      if (prepApplies) table = await window.api.lexical.prepBuild(language, units.map((u) => u.text), preparation)
      if (runIdRef.current !== runId) return
      const res = await window.api.lexical.run({
        runId,
        testId: test.id,
        language,
        params,
        units: units.map((u) => ({ id: u.id, name: u.name, document: u.document, text: u.text, parts: u.parts, kind: u.kind, variables: u.variables, date: u.date })),
        ...(table ? { preparation: table } : {}),
        ...(groups ? { groups: { names: groups.names, of: groups.of, people: groups.people } } : {}) // labiia_quali
      })
      if (runIdRef.current !== runId) return
      if (res.ok && res.files) {
        const read = { ...(participantsOnly ? { participantsOnly } : {}), ...(ignoreLabels ? { ignoreLabels } : {}), ...(masking ? { masked: true } : {}) }
        setResult({ files: res.files, summary: res.summary, corpus: res.corpus, ranWith: runSignature, ranAt: new Date().toISOString(), ...(participantsOnly || ignoreLabels || masking ? { read } : {}) })
        scrollToResult.current = true
      } else if (res.error !== 'cancelled') {
        setRunError({
          text: runErrorText(res.error ?? 'failed', res.detail, res.missingPackages),
          detail: res.error === 'r-failed' ? res.detail : undefined,
          diagnose: needsDiagnostics(res.error ?? 'failed')
        })
        if (res.error === 'r-packages-missing') void useLexicalRStore.getState().checkPackages(test.rPackages)
      }
    } catch (err) {
      setRunError({ text: runErrorText('failed', String(err)), diagnose: true })
    } finally {
      if (runIdRef.current === runId) {
        runIdRef.current = null
        setRunning(null)
        setProgress(null)
      }
    }
  }, [test, language, params, units, runSignature, prepApplies, preparation, participantsOnly, ignoreLabels, masking, groups])

  // labiia_quali: a word of a group opens as a concordance of that group's texts.
  const openWord = useCallback((group: string, term: string, forms: string[] | undefined) => {
    if (!groups) return
    const place = placeOfGroup(scoped, groups, group)
    if (place.sourceGuids.length === 0) return
    const own = cellScopeOf(docFilter, place.column, scoped)
    window.api.sendAnalysisAction('open-concordance', wordInTexts(term, forms, language), place.sourceGuids, place.filter ? { ...own, filter: { ...own?.filter, ...place.filter } } : own)
  }, [groups, scoped, docFilter, language])

  // A fresh result sits below the settings: bring it into view once it is drawn.
  useEffect(() => {
    if (!scrollToResult.current || running || !result) return
    scrollToResult.current = false
    resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [result, running])

  const handleCancel = useCallback(() => {
    const runId = runIdRef.current
    if (!runId) return
    runIdRef.current = null
    setRunning(null)
    setProgress(null)
    void window.api.lexical.cancelRun(runId)
  }, [])

  const handleRename = useCallback((newName: string) => {
    setAnalysisName(newName)
    renameSavedAnalysis(analysisGuid, newName)
    if (inTab) inTab.onSaved('', newName)
  }, [analysisGuid, inTab])

  /** What the analysis records: its own choices and those in effect now for its spreadsheets. */
  const tableUnitsNow = useCallback((): TableUnits => ({
    ...tableUnits,
    ...Object.fromEntries(sheets.map((s) => [s.guid, unitOfSheet(s.guid)]))
  }), [tableUnits, sheets, unitOfSheet])

  const chooseSheetUnit = (guid: string, value: LexicalUnitOfTable): void => {
    if (!canEditProject()) return
    // A saved analysis keeps its own record; a new one just follows the project.
    if (isExisting || tableUnits) setTableUnits({ ...tableUnitsNow(), [guid]: value })
    editLabiia((d) => (d.tables[guid]?.lexicalUnit === value ? undefined : { tables: { ...d.tables, [guid]: { lexicalUnit: value } } }))
  }

  const handleExportCorpus = async (): Promise<void> => {
    try {
      const mask = await askMask(maskRun) // labiia_quali: the corpus keeps the mark where something was cut
      if (mask === undefined) return
      const corpus = mask ? mask.data(unmasked, 'cut') : unmasked
      const built = buildUnits(corpus, lexicalUnitOptions(unit, filteredSourceGuids, { rowSources, codeGuids, includeSubcodes, ...reading }))
      const name = `${analysisName || 'corpus'}.txt`
      const path = await withDecision(mask, () => window.api.labiiaExportCorpus(toIramuteq(corpus, built.units), mask ? mask.fileName(name) : name))
      setExported(path ? { units, path } : null)
    } catch (err) {
      setExported({ units, error: String(err) })
    }
  }

  const handleSave = useCallback((name: string) => {
    setAnalysisName(name)
    setShowSaveDialog(false)
    // A new analysis records even when it read no spreadsheet, or it would later
    // be taken for one saved before there was a choice.
    const recorded = unit === 'document' ? tableUnitsNow() : tableUnits ?? (isExisting ? undefined : {})
    setTableUnits(recorded)
    const own = {
      ...(savedUnit ? { unit: savedUnit } : {}), ...(recorded ? { tableUnits: recorded } : {}),
      ...(participantsOnly ? { participantsOnly } : {}), ...(ignoreLabels ? { ignoreLabels } : {})
    }
    window.api.sendAnalysisAction('save-analysis', {
      guid: analysisGuid,
      toolType: lexicalToolType(test.id),
      name,
      config: { docFilter, source, ...own, codeGuids, includeSubcodes, language, params, usePreparation, result }
    })
    setBaseline({ docFilter, source, unit: savedUnit, tableUnits: recorded, participantsOnly, ignoreLabels, codeGuids, includeSubcodes, language, params, usePreparation, ranAt: resultStamp(result) })
    if (inTab) inTab.onSaved(analysisGuid, name)
  }, [analysisGuid, test.id, isExisting, docFilter, source, unit, savedUnit, tableUnits, tableUnitsNow, participantsOnly, ignoreLabels, codeGuids, includeSubcodes, language, params, usePreparation, result, inTab, setBaseline])

  useRegisterToolSave(inTab?.tabId, () => {
    if (isExisting) {
      handleSave(analysisName)
      return true
    }
    setShowSaveDialog(true)
    return false
  })

  const setParam = (key: string, value: LexicalParamValue): void => setParams((p) => ({ ...p, [key]: value }))
  const advanced = new Set(test.advanced ?? [])
  const mainParams = test.params.filter((p) => !advanced.has(p.key) && p.key !== GROUP_BY)
  const advancedParams = test.params.filter((p) => advanced.has(p.key))
  // Settings the test chooses itself while its automatic switch is on.
  const automaticKeys = test.automatic && params[test.automatic.switch] === true ? new Set(test.automatic.keys) : null
  const isAutomatic = (key: string): boolean => automaticKeys?.has(key) ?? false

  return (
    <div className="lex-tab">
      <div className="lex-header">
        <h2>
          <Icon icon={test.icon} className="analysis-header-icon" style={{ fontSize: 16, color: test.color }} />
          {test.label}{isExisting ? ':' : ''}
          {isExisting && <EditableTitleSuffix name={analysisName} onRename={handleRename} />}
        </h2>
        <div style={{ flex: 1 }} />
        <button className="secondary lex-header-btn" onClick={() => inTab?.onClose()}>{t('labiia.lexical.close')}</button>
        {isExisting && dirty && (
          <button className="secondary lex-header-btn" onClick={handleDiscard}>{t('labiia.lexical.discardChanges')}</button>
        )}
        {isExisting ? (
          <button className="lex-header-btn" disabled={!dirty} onClick={() => handleSave(analysisName)}>
            {dirty ? t('labiia.lexical.updateAnalysis') : t('labiia.lexical.saved')}
          </button>
        ) : (
          <button className="lex-header-btn" onClick={() => setShowSaveDialog(true)}>{t('labiia.lexical.saveAnalysis')}</button>
        )}
        {/* Clearance for the floating MemoFab. */}
        <div style={{ width: 36, flexShrink: 0 }} />
      </div>

      {showSaveDialog && (
        <SaveDialog initial={analysisName} onCancel={() => setShowSaveDialog(false)} onSave={handleSave} />
      )}

      <div className="lex-body">
        <p className="lex-description">{test.description}</p>

        {/* The first choice: what one text is. */}
        <div className="analysis-section lex-section lex-grid">
          <div className="lex-field lex-unit-field">
            <span className="lex-label">{t('labiia.lexical.unit.title')}</span>
            <SegmentedControl<LexicalUnit>
              value={unit}
              onChange={(v) => {
                setSource(v === 'code' ? 'codes' : 'documents')
                setSavedUnit(v === 'document' || v === 'code' ? undefined : v)
                // With codes, the documents only narrow the passages: they start folded away.
                setDocSectionOpen(v !== 'code')
              }}
              label={t('labiia.lexical.unit.title')}
              options={[
                { value: 'document', label: t('labiia.lexical.unit.document') },
                ...(unit === 'respondent' || data.sources.some((s) => s.sourceType === 'survey')
                  ? [{ value: 'respondent' as const, label: t('labiia.lexical.unit.respondent') }]
                  : []),
                ...(ofCases || hasCases
                  ? [
                    { value: 'case' as const, label: t('labiia.lexical.unit.case') },
                    { value: 'case-in-document' as const, label: t('labiia.lexical.unit.caseInDocument') }
                  ]
                  : []),
                // labiia_quali: the same passage may have two codes, so codes are not groups of texts.
                ...(comparesGroups && unit !== 'code' ? [] : [{ value: 'code' as const, label: t('labiia.lexical.unit.code') }])
              ]}
            />
            <span className="lex-muted" role="status">
              {t('labiia.lexical.unit.textsIn', { count: units.length })}
              {emptyRows > 0 && <> · {t('labiia.lexical.unit.emptyRows', { count: emptyRows })}</>}
            </span>
            {unit === 'respondent' && <span className="lex-muted">{t('labiia.lexical.unit.respondentHelp')}</span>}
            {unit === 'case' && <span className="lex-muted">{t('labiia.lexical.unit.caseHelp')}</span>}
            {unit === 'case-in-document' && <span className="lex-muted">{t('labiia.lexical.unit.caseInDocumentHelp')}</span>}
            {(hasCases || participantsOnly) && (
              <label className="lex-field lex-field-check" title={t('labiia.lexical.unit.participantsOnlyHelp')}>
                <input type="checkbox" checked={participantsOnly} onChange={(e) => setParticipantsOnly(e.target.checked)} />
                <span>{t('labiia.lexical.unit.participantsOnly')}</span>
              </label>
            )}
            {(hasConversation || ignoreLabels) && (
              <label className="lex-field lex-field-check" title={t('labiia.lexical.unit.ignoreLabelsHelp')}>
                <input type="checkbox" checked={ignoreLabels} onChange={(e) => setIgnoreLabels(e.target.checked)} />
                <span>{t('labiia.lexical.unit.ignoreLabels')}</span>
              </label>
            )}
            {!!leftOut?.noSpeakers.size && (
              <span className="lex-note lex-note-warn" role="status">
                <Icon icon={faExclamationTriangle} style={{ fontSize: 12 }} />
                {t('labiia.lexical.unit.noSpeakers', { count: leftOut.noSpeakers.size })}
              </span>
            )}
            {!!leftOut?.noParticipants.size && (
              <span className="lex-note lex-note-warn" role="status">
                <Icon icon={faExclamationTriangle} style={{ fontSize: 12 }} />
                {t('labiia.lexical.unit.noParticipants', { count: leftOut.noParticipants.size })}
              </span>
            )}
          </div>
          {unit === 'document' && sheets.length > 0 && (
            <div className="lex-field lex-unit-field">
              <span className="lex-label">{t('labiia.lexical.unit.sheets')}</span>
              {sheets.map((sheet) => {
                const own = unitOfSheet(sheet.guid)
                const project = projectTables[sheet.guid]?.lexicalUnit ?? 'whole'
                const rows = Object.keys(data.surveyEntityLabels?.[sheet.guid]?.respondents ?? {}).length
                return (
                  <div key={sheet.guid} className="lex-unit-sheet">
                    <span className="lex-unit-name">{sheet.name} <span className="lex-muted">({t('labiia.lexical.unit.rows', { count: rows })})</span></span>
                    <select
                      value={own}
                      aria-label={t('labiia.lexical.unit.sheetChoice', { name: sheet.name })}
                      onChange={(e) => chooseSheetUnit(sheet.guid, e.target.value as LexicalUnitOfTable)}
                    >
                      <option value="row">{t('labiia.lexical.unit.byRow')}</option>
                      <option value="whole">{t('labiia.lexical.unit.whole')}</option>
                    </select>
                    {own !== project && (
                      <span className="lex-note lex-note-warn lex-unit-diverges">
                        <Icon icon={faExclamationTriangle} style={{ fontSize: 12 }} />
                        {project === 'row' ? t('labiia.lexical.unit.projectByRow') : t('labiia.lexical.unit.projectWhole')}
                        <button className="secondary lex-small-btn" onClick={() => chooseSheetUnit(sheet.guid, project)}>
                          {t('labiia.lexical.unit.useProject')}
                        </button>
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <label className="lex-field">
            <span className="lex-label">{t('labiia.lexical.corpusLanguage')}</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value as CorpusLanguage)}>
              {CORPUS_LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
            {test.id === 'sentiment' && language === 'es' && <span className="lex-muted">{t('labiia.lexical.sentimentSpanishHelp')}</span>}
          </label>
          <div className="lex-field">
            <span className="lex-label">{t('labiia.lexical.prep.title')}</span>
            <div className="lex-prep-inline">
              <button className="secondary lex-small-btn" onClick={() => setShowPreparation(true)}>{t('labiia.lexical.prep.open')}</button>
              <span className="lex-muted">{preparationActive(preparation) ? t('labiia.lexical.prep.statusOn') : t('labiia.lexical.prep.statusOff')}</span>
            </div>
            {preparationActive(preparation) && (
              <label className="lex-field-check" title={t('labiia.lexical.prep.useHelp')}>
                <input type="checkbox" checked={usePreparation} onChange={(e) => setUsePreparation(e.target.checked)} />
                <span>{t('labiia.lexical.prep.useInAnalysis')}</span>
              </label>
            )}
          </div>
        </div>

        {showPreparation && (
          <CorpusPreparationDialog
            initial={preparation}
            language={language}
            texts={units.map((u) => u.text)}
            onCancel={() => setShowPreparation(false)}
            onSave={(p) => {
              setCorpusPreparation(p)
              setShowPreparation(false)
            }}
          />
        )}

        {codeTexts && (
          <div className="analysis-section lex-section">
            <div className="lex-codes-head">
              <span className="lex-section-title">{t('labiia.lexical.codes')}</span>
              <span className="lex-section-summary">
                {t('labiia.lexical.code', { count: units.length })} · {t('labiia.lexical.aboutWord', { count: wordEstimate })}
              </span>
            </div>
            <div className="lex-codes-head" style={{ marginTop: 8 }}>
              <ManualSelectButton
                kinds={['code']}
                data={data}
                title={t('labiia.lexical.codes')}
                label={codeGuids.length ? t('labiia.lexical.changeCodes') : t('labiia.lexical.chooseCodes')}
                onPicked={(picked) => setCodeGuids([...new Set([...codeGuids, ...(picked.code ?? []).map((c) => c.guid)])])}
              />
              <label className="lex-field-check">
                <input type="checkbox" checked={includeSubcodes} onChange={(e) => setIncludeSubcodes(e.target.checked)} />
                <span>{t('labiia.lexical.includeSubcodes')}</span>
              </label>
            </div>
            {codeGuids.length > 0 && (
              <div className="lex-chips">
                {codeGuids.map((g) => {
                  const code = data.codes.find((c) => c.guid === g)
                  const count = codeTexts.passageCounts[g] ?? 0
                  return (
                    <span key={g} className="lex-chip" style={{ borderColor: code?.color ?? 'var(--border)' }}>
                      {code?.name ?? g}
                      <span className="lex-chip-count">{t('labiia.lexical.passage', { count: count })}</span>
                      <button className="lex-chip-x" title={t('labiia.lexical.remove')} onClick={() => setCodeGuids(codeGuids.filter((x) => x !== g))}>×</button>
                    </span>
                  )
                })}
              </div>
            )}
            <div className="lex-note">
              {codeGuids.length === 0
                ? t('labiia.lexical.chooseTheCodesToAnalyse')
                : t('labiia.lexical.eachCodeIsOneText')}
              {codeTexts.passagesWithoutText > 0 && (
                <> · {t('labiia.lexical.passageWithoutTextImageOr', { count: codeTexts.passagesWithoutText })}</>
              )}
            </div>
            {codeTexts.codesWithoutText.length > 0 && (
              <div className="lex-note">
                <Icon icon={faExclamationTriangle} style={{ fontSize: 12 }} />
                {t('labiia.lexical.codeHasNoPassageWith', { count: codeTexts.codesWithoutText.length })}
                {': '}{codeTexts.codesWithoutText.slice(0, 5).join(', ')}{codeTexts.codesWithoutText.length > 5 ? '…' : ''}
              </div>
            )}
          </div>
        )}

        <div className="analysis-section lex-section">
          <div className="lex-section-toggle" onClick={() => setDocSectionOpen(!docSectionOpen)}>
            <Icon icon={docSectionOpen ? faChevronDown : faChevronRight} style={{ fontSize: 12, color: 'var(--text-muted)' }} />
            <span className="lex-section-title">{codeTexts ? t('labiia.lexical.limitToDocumentsOptional') : t('labiia.lexical.selectDocuments')}</span>
            <span className="lex-section-summary">
              {codeTexts
                ? t('labiia.lexical.document', { count: filteredSourceGuids.length })
                : <>
                  {unit === 'document' && rowSources.size === 0
                    ? t('labiia.lexical.document2', { count: units.length })
                    : t('labiia.lexical.document', { count: filteredSourceGuids.length })} · {t('labiia.lexical.aboutWord2', { count: wordEstimate })}
                </>}
            </span>
          </div>
          {docSectionOpen && (
            <div style={{ marginTop: 10, minHeight: 160 }}>
              <DocumentSelector flatFilter="union" sources={data.sources} tags={data.tags} categories={data.categories} folders={data.folders} sourceFolder={data.sourceFolder} tagMembers={data.tagMembers} respondentTagMembers={data.respondentTagMembers} questionTagMembers={data.questionTagMembers} surveyEntityLabels={data.surveyEntityLabels} labiia={data.labiia} filter={docFilter} onChange={setDocFilter} />
            </div>
          )}
          {skipped.length > 0 && (
            <div className="lex-note">
              <Icon icon={faExclamationTriangle} style={{ fontSize: 12 }} />
              {ofCases
                ? t('labiia.lexical.unit.casesWithoutText', { count: skipped.length })
                : t('labiia.lexical.documentHasNoTextAnd', { count: skipped.length })}
              {': '}{skipped.slice(0, 5).map((s) => s.name).join(', ')}{skipped.length > 5 ? '…' : ''}
            </div>
          )}
        </div>


        {test.params.length > 0 && (
          <div className="analysis-section lex-section">
            <div className="lex-section-title" style={{ marginBottom: 10 }}>{t('labiia.lexical.settings')}</div>
            <div className="lex-grid">
              {comparesGroups && <GroupChoice data={scoped} textIds={textIds} value={groupBy} groups={groups} onChange={(v) => setParam(GROUP_BY, v)} />}
              {mainParams.map((p) => <ParamField key={p.key} param={p} value={params[p.key]} onChange={setParam} automatic={isAutomatic(p.key)} />)}
            </div>
            {advancedParams.length > 0 && (
              <>
                <div className="lex-section-toggle" style={{ marginTop: 12 }} onClick={() => setShowAdvanced(!showAdvanced)}>
                  <Icon icon={showAdvanced ? faChevronDown : faChevronRight} style={{ fontSize: 12, color: 'var(--text-muted)' }} />
                  <span className="lex-advanced-title">{t('labiia.lexical.moreSettings')}</span>
                </div>
                {showAdvanced && (
                  <div className="lex-grid" style={{ marginTop: 10 }}>
                    {advancedParams.map((p) => <ParamField key={p.key} param={p} value={params[p.key]} onChange={setParam} automatic={isAutomatic(p.key)} />)}
                  </div>
                )}
              </>
            )}
            <button className="secondary lex-reset" onClick={() => setParams(defaultParams(test, comparesGroups ? { [GROUP_BY]: groupBy } : undefined))}>{t('labiia.lexical.restoreDefaults')}</button>
          </div>
        )}

        {test.engine === 'r' && <RStatusPanel packages={test.rPackages} />}

        {marked && ( // labiia_quali
          <label className="lex-field-check" title={t('labiia.redaction.lexical.help')}>
            <input type="checkbox" checked={maskRun} onChange={(e) => setMaskRun(e.target.checked)} />
            <span>{t('labiia.redaction.lexical.run')}</span>
          </label>
        )}

        <div className="lex-run-row">
          <button className="lex-run" disabled={!canRun} onClick={() => void handleRun()}>
            {result ? t('labiia.lexical.runAgain') : t('labiia.lexical.run')}
          </button>
          <button className="secondary lex-small-btn lex-export" disabled={units.length === 0} onClick={() => void handleExportCorpus()}>
            {t('labiia.lexical.unit.export')}
          </button>
          {!connected && <span className="lex-run-note">{t('labiia.lexical.thisTestIsStillBeing')}</span>}
          {connected && units.length === 0 && (
            <span className="lex-run-note">
              {unit === 'code'
                ? t('labiia.lexical.chooseAtLeastOneCode')
                : ofCases ? t('labiia.lexical.unit.noCaseText') : participantsOnly && filteredSourceGuids.length > 0
                  ? t('labiia.lexical.unit.noParticipantText')
                  : t('labiia.lexical.chooseAtLeastOneDocument')}
            </span>
          )}
        </div>

        {exported && exported.units === units && (
          <div className={exported.error ? 'lex-note lex-note-error' : 'lex-note'} role="status">
            {exported.error
              ? t('labiia.lexical.unit.exportFailed', { detail: exported.error })
              : t('labiia.lexical.unit.exported', { path: exported.path })}
          </div>
        )}

        {running && <RunProgressNotice progress={progress} onCancel={handleCancel} />}
        {runError && (
          <div className="analysis-section lex-section lex-run-error">
            <div className="lex-r-line lex-r-bad"><Icon icon={faExclamationTriangle} style={{ fontSize: 13 }} /><span>{runError.text}</span></div>
            {runError.detail && (
              <details className="lex-details">
                <summary>{t('labiia.lexical.detailsFromR')}</summary>
                <pre>{runError.detail}</pre>
              </details>
            )}
            {runError.diagnose && <div className="lex-r-actions"><DiagnosticsButton /></div>}
          </div>
        )}
        <div ref={resultRef}>
          {result && !running && (
            <LexicalResultView
              result={result}
              stale={result.ranWith !== runSignature}
              title={test.label}
              onOpenWord={groups && result.ranWith === runSignature ? openWord : undefined}
              onChangeFile={(name, data) => setResult((r) => r && { ...r, editedAt: new Date().toISOString(), files: r.files.map((f) => (f.name === name ? { ...f, data } : f)) })}
            />
          )}
        </div>
      </div>
    </div>
  )
}

/** A result's identity for dirty tracking: when it ran and when it was last changed in place. */
function resultStamp(result: StoredLexicalResult | undefined): string {
  return result ? `${result.ranAt}${result.editedAt ? `|${result.editedAt}` : ''}` : ''
}

function ParamField({ param, value, onChange, automatic = false }: { param: LexicalParam; value: LexicalParamValue; onChange: (key: string, v: LexicalParamValue) => void; automatic?: boolean }) {
  // A setting chosen automatically stays visible but cannot be edited, and says why.
  const title = automatic ? t('labiia.lexical.chosenAutomatically') : param.help
  if (param.kind === 'bool') {
    return (
      <label className="lex-field lex-field-check" title={title} style={automatic ? { opacity: 0.55 } : undefined}>
        <input type="checkbox" checked={value === true} disabled={automatic} onChange={(e) => onChange(param.key, e.target.checked)} />
        <span>{param.label}</span>
      </label>
    )
  }
  return (
    <label className="lex-field" title={title} style={automatic ? { opacity: 0.55 } : undefined}>
      <span className="lex-label">{param.label}</span>
      {param.kind === 'select' ? (
        <select value={String(value)} disabled={automatic} onChange={(e) => onChange(param.key, e.target.value)}>
          {param.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : param.kind === 'text' ? (
        <input type="text" value={String(value)} disabled={automatic} placeholder={param.placeholder} onChange={(e) => onChange(param.key, e.target.value)} />
      ) : (
        <input
          type="number"
          disabled={automatic}
          min={param.min}
          max={param.max}
          step={param.kind === 'number' ? param.step : (param.step ?? 1)}
          value={Number(value)}
          onChange={(e) => {
            const n = e.target.valueAsNumber
            if (Number.isFinite(n)) onChange(param.key, n)
          }}
          onBlur={(e) => {
            // Keep the value inside the test's range once the user leaves the field.
            const n = e.target.valueAsNumber
            const v = Number.isFinite(n) ? Math.min(param.max, Math.max(param.min, n)) : param.default
            onChange(param.key, param.kind === 'int' ? Math.round(v) : v)
          }}
        />
      )}
    </label>
  )
}

function SaveDialog({ initial, onCancel, onSave }: { initial: string; onCancel: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial)
  const submit = (): void => onSave(name.trim() || t('labiia.lexical.untitled'))
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{t('labiia.lexical.saveAnalysis')}</h2>
        <input
          autoFocus
          type="text"
          value={name}
          placeholder={t('labiia.lexical.analysisName')}
          style={{ width: '100%' }}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
            if (e.key === 'Escape') onCancel()
          }}
        />
        <div className="modal-actions">
          <button className="secondary" onClick={onCancel}>{t('labiia.lexical.cancel')}</button>
          <button onClick={submit}>{t('labiia.lexical.save')}</button>
        </div>
      </div>
    </div>
  )
}

/** Rough word count for the selection summary (the real count comes from corpus preparation). */
function countWords(text: string): number {
  const m = text.match(/[\p{L}\p{M}\p{N}]+/gu)
  return m ? m.length : 0
}
