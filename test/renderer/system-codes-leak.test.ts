// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Code, CodeCondition, PlainTextSelection, Query, TextSource } from '../../src/renderer/models/types'
import { SYSTEM_ROOT_GUID, analyticCodes, analyticSources, familyOf, systemCodes } from '../../src/renderer/labiia/system-codes'
import { loadLabiiaState } from '../../src/renderer/labiia/state/store'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { buildQueryBuilderInitData } from '../../src/renderer/utils/build-query-builder-init-data'
import { useLiveAnalysisData, type LiveAnalysisData } from '../../src/renderer/components/Analysis/use-live-analysis-data'
import { openProjectCoder } from '../../src/renderer/components/Analysis/intercoder/load-coders'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { runTool } from '../../src/renderer/utils/ai/tools'
import { sendCodebookData } from '../../src/renderer/app/other-windows'
import { StatusBar } from '../../src/renderer/components/StatusBar'
import { codeUnits } from '../../src/renderer/components/Lexical/lexical-units'
import { installCodeHistory } from '../../src/renderer/labiia/code-history-store'
import { useHistoryState, emptyHistory, withHistory } from '../../src/renderer/labiia/code-history-model'
import { flattenCodes } from '../../src/renderer/utils/code-tree'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'

// Cases and the evidence of records are stored as codes and coded passages.
// The researcher's results must not count them: a code frequency, a query
// for "any code" or a codebook that included the people who spoke would be
// wrong. Every place that gives out codes or codings is checked here with
// the same project.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const code = (guid: string, name: string, children: Code[] = [], isCodable = true): Code =>
  ({ guid, name, isCodable, color: '#123456', children }) as Code
const sel = (guid: string, start: number, end: number, ...codeGuids: string[]): PlainTextSelection =>
  ({ guid, startPosition: start, endPosition: end, codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c })) }) as PlainTextSelection

const text = 'Ana fala da escola. Bia fala da saúde.'
const codes = [
  code('ESCOLA', 'Escola', [code('AULA', 'Aula')]),
  code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana'), code('BIA', 'Bia')], false),
  code(SYSTEM_ROOT_GUID.records, 'Fichas', [code('POLITICA', 'Política')], false)
]
const HIDDEN = [SYSTEM_ROOT_GUID.cases, SYSTEM_ROOT_GUID.records, 'ANA', 'BIA', 'POLITICA']
const HIDDEN_NAMES = /Casos|Fichas|\bAna\b|\bBia\b|Política/

const source = {
  guid: 'DOC', name: 'Grupo', sourceType: 'text',
  selections: [
    sel('ONLY-CASE', 0, 19, 'ANA'),
    sel('SHARED', 20, 38, 'ESCOLA', 'BIA'),
    sel('ONLY-CODE', 4, 8, 'AULA'),
    sel('ONLY-RECORD', 12, 18, 'POLITICA')
  ]
} as unknown as TextSource

beforeEach(() => {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useDocumentStore.setState({ sources: [source], sourceContents: { DOC: text }, folders: [], sourceFolder: {} })
  useCodeStore.getState().setCodes(codes)
  useTagStore.setState({
    categories: [{ guid: 'SEXO', name: 'Sexo', type: 'text' }],
    tags: [{ guid: 'F', name: 'F', categoryGuid: 'SEXO', value: 'F', memberSourceGuids: [], memberCodeGuids: ['ANA'] }]
  })
  loadLabiiaState({ cases: { ANA: { role: 'participant', aliases: ['ANA'] }, BIA: { role: 'moderator' } } })
})

/** Fails when any system code, or a coding of one, is anywhere in `value`. */
function expectNoSystemCode(value: unknown): void {
  const json = JSON.stringify(value)
  for (const guid of HIDDEN) expect(json).not.toContain(`"${guid}"`)
}

describe('the predicate', () => {
  it('knows each family by its top-level code, at any depth and in a flat list', () => {
    expect(familyOf('BIA', codes)).toBe('cases')
    expect(familyOf('POLITICA', codes)).toBe('records')
    expect(familyOf('AULA', codes)).toBeNull()
    expect(familyOf('BIA', flattenCodes(codes))).toBe('cases')
    const nested = [code('X', 'X', [codes[1]])]
    expect(analyticCodes(nested)).toEqual([code('X', 'X')])
    expect(systemCodes('cases', nested).map((c) => c.guid)).toEqual(['ANA', 'BIA'])
  })

  it('gives back the same arrays when there is nothing to hide, and the same result every time', () => {
    const plain = [codes[0]]
    expect(analyticCodes(plain)).toBe(plain)
    const sources = [source]
    expect(analyticSources(sources, plain)).toBe(sources)
    expect(analyticCodes(codes)).toBe(analyticCodes(codes))
    expect(analyticSources(sources, codes)).toBe(analyticSources(sources, codes))
    // The researcher's own codings are untouched.
    expect(analyticSources(sources, codes)[0].selections.map((s) => [s.guid, s.codings.map((c) => c.codeGuid)]))
      .toEqual([['SHARED', ['ESCOLA']], ['ONLY-CODE', ['AULA']]])
  })
})

describe('no analysis receives cases or records as codes', () => {
  it('in the data of the analysis tools, where cases come apart', () => {
    const { labiia, ...data } = buildAnalysisInitData('code-frequencies')
    expectNoSystemCode(data)
    expect(labiia!.cases.map((c) => [c.name, c.role, c.aliases])).toEqual([['Ana', 'participant', ['ANA']], ['Bia', 'moderator', []]])
    expect(labiia!.caseSelections.DOC.map((s) => s.codings.map((c) => c.codeGuid))).toEqual([['ANA'], ['BIA']])
    expect(labiia!.codeTagMembers).toEqual({ F: ['ANA'] })
  })

  it('nor in the data an open tool follows, which is the same', () => {
    let live: LiveAnalysisData | null = null
    const Tool = () => { live = useLiveAnalysisData(); return null }
    const root = createRoot(document.createElement('div'))
    act(() => root.render(createElement(Tool)))
    const { labiia, ...data } = live!
    expectNoSystemCode(data)
    expect(labiia).toEqual(buildAnalysisInitData('code-frequencies').labiia)
    act(() => root.unmount())
  })

  it('in the Query Builder, the agreement between coders and the lexical analyses by code', () => {
    const { priorQuery: _q, labiia, ...builder } = buildQueryBuilderInitData()
    expectNoSystemCode(builder)
    // The Case boxes of its Document Selector get the cases apart, as the tools do.
    expect(labiia).toEqual(buildAnalysisInitData('code-frequencies').labiia)
    expectNoSystemCode({ codes: openProjectCoder().codes, sources: openProjectCoder().sources })
    const units = codeUnits(buildAnalysisInitData('code-frequencies'), ['DOC'], ['ESCOLA', 'ANA'], false)
    expect(units.units.map((u) => u.text)).toEqual(['Bia fala da saúde.'])
  })
})

describe('queries', () => {
  const run = (codeCondition: CodeCondition) =>
    executeQuery({ documentFilter: {}, codeCondition } as Query, [source], { DOC: text }, flattenCodes(codes), [])
  const ids = (c: CodeCondition) => run(c).map((r) => r.selectionGuid)

  it('see only the researcher\'s codings', () => {
    expect(ids({ type: 'any' })).toEqual(['SHARED', 'ONLY-CODE'])
    expect(ids({ type: 'not', condition: { type: 'code', codeGuid: 'AULA' } })).toEqual(['SHARED'])
    expect(run({ type: 'code', codeGuid: 'ESCOLA' })[0].matchedCodes.map((c) => c.name)).toEqual(['Escola'])
    expect(ids({ type: 'or', conditions: [{ type: 'any' }, { type: 'text', searchText: 'xyz' }] })).toEqual(['SHARED', 'ONLY-CODE'])
    // Overlap with "any code": the speech around a passage is not another code.
    expect(run({ type: 'overlap', condition1: { type: 'code', codeGuid: 'AULA' }, condition2: { type: 'any' } })
      .flatMap((r) => r.matchedCodes.map((c) => c.name)).filter((n) => HIDDEN_NAMES.test(n))).toEqual([])
  })

  it('see a case or a record only when they name it', () => {
    expect(ids({ type: 'code', codeGuid: 'ANA' })).toEqual(['ONLY-CASE'])
    expect(ids({ type: 'code', codeGuid: SYSTEM_ROOT_GUID.cases, includeSubcodes: true })).toEqual(['ONLY-CASE', 'SHARED'])
    // Naming a case does not make its speech count as "any code".
    expect(ids({ type: 'and', conditions: [{ type: 'any' }, { type: 'code', codeGuid: 'BIA' }] })).toEqual(['SHARED'])
    expect(ids({ type: 'and', conditions: [{ type: 'any' }, { type: 'code', codeGuid: 'ANA' }] })).toEqual([])
  })
})

describe('what leaves the program', () => {
  it('the AI connection neither lists, reads nor proposes codings with them', () => {
    const refs = { documents: {}, codes: {}, passages: {}, newCodes: {} } as unknown as Parameters<typeof runTool>[2]
    runTool('list_documents', {}, refs)
    const list = runTool('list_codes', {}, refs).content
    expect(list).toContain('Escola')
    expect(list).not.toMatch(HIDDEN_NAMES)
    // Even a reference handed out before they existed as cases finds nothing.
    refs.codes.C9 = 'ANA'
    expect(runTool('coded_passages', { code: 'C9' }, refs).isError).toBe(true)
    expect(runTool('propose_coding', { document: 'D1', code: 'C9', quote: 'escola' }, refs).isError).toBe(true)
    expect(runTool('propose_code_change', { code: 'C9', name: 'X' }, refs).isError).toBe(true)
    expect(runTool('propose_new_code', { name: 'X', parent: 'C9' }, refs).isError).toBe(true)
  })

  it('the codebook window has only the researcher\'s codes', () => {
    const openCodebookWindow = vi.fn()
    vi.stubGlobal('api', undefined)
    ;(window as unknown as { api: unknown }).api = { openCodebookWindow }
    sendCodebookData()
    expect(JSON.stringify(openCodebookWindow.mock.calls[0][0].codes)).not.toMatch(HIDDEN_NAMES)
  })
})

it('the status bar counts the researcher\'s codes', () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  act(() => root.render(createElement(StatusBar)))
  expect(host.textContent).toContain('2 codes')
  act(() => root.unmount())
})

it('the history of the codes does not record cases, nor lists them when it starts', () => {
  installCodeHistory()
  useHistoryState.setState({ owner: null, history: emptyHistory() })
  useCodeStore.getState().addCode('Carla', '#111', SYSTEM_ROOT_GUID.cases)
  useCodeStore.getState().renameCode('ANA', 'Ana Maria')
  expect(useHistoryState.getState().history.entries).toEqual([])
  const saved = withHistory({ project: { creatingUserGUID: 'other', codes } }).project as unknown as { labiiaCodeHistory: { entries: unknown[] } }
  expectNoSystemCode(saved.labiiaCodeHistory.entries)
})

// A new version of Magnolia can bring a new list of codes that knows nothing
// of cases. Every file that reads the codes either filters them or is here,
// with the reason it may see them all.
const SEES_EVERY_CODE: Record<string, string> = {
  'app/project-file.ts': 'saves the project',
  'components/AI/AiReviewBar.tsx': 'only watches for changes',
  'components/AI/AiReviewTab.tsx': 'names the codes of proposals',
  'components/AI/Auto/AcSpecDialog.tsx': 'uses the analysis data, already filtered',
  'components/AI/Auto/spec-common.tsx': 'only watches for changes',
  'components/Analysis/intercoder/IntercoderAgreement.tsx': 'only watches for changes; load-coders filters',
  'components/DocumentViewer/VideoDocumentViewer.tsx': 'finds codes by hotkey, which cases do not have',
  'components/Merge/MergeReviewWindow.tsx': 'names the codes of codings from two copies',
  'labiia/ai/deliver.ts': 'picks the next colour',
  'labiia/cases/CaseBox.tsx': 'only watches for changes',
  'labiia/cases/speaker-brackets-view.tsx': 'names the cases: only theirs are read from the tree',
  'labiia/CodeHistoryDialog.tsx': 'names the codes of recorded changes',
  'labiia/records/reader-card.tsx': 'names the case a record is about and the colour of its type',
  'labiia/records/reader-marks-view.tsx': 'hands the tree to reader-marks, which reads only the record types',
  'labiia/records/reader-menu.tsx': 'names the case a record is about and the colour of its type',
  'labiia/code-tools/code-memo.ts': 'code-memo-lookup leaves the system codes out',
  'labiia/redaction/index.ts': 'hides the passages of any code marked as sensitive',
  'labiia/redaction/SensitiveCode.tsx': 'marks a code because the one above it is marked',
  'labiia/redaction/ask.tsx': 'hands the tree to the snapshot, which keeps only the marked families, without names',
  'labiia/redaction/windows.ts': 'only asks whether anything is marked',
  'labiia/split-code/split.ts': 'adds the subcodes to the tree as it is, whole',
  'labiia/system-codes/roots.ts': 'makes the top-level codes of cases and records',
  'labiia/tables/query-table-data.ts': 'hands the whole tree to the table rows, which need the cases and filter the codes',
  'labiia/transparency/collect.ts': 'hands the whole tree to the report model, which needs the cases and filters the codes',
  'labiia/text-edit/session.ts': 'hands the whole tree to the edit of a text, which names the cases whose speech it touches apart from the codes',
  'stores/code-store.ts': 'holds them',
  'stores/document-store.ts': 'tells a speech from a code when a passage is moved',
  'stores/merge-review-store.ts': 'compares two copies whole',
  'stores/query-store.ts': 'hands them to the query engine, which filters',
  'stores/undo-store.ts': 'restores them',
  'utils/ai/apply.ts': 'picks the next colour',
  'utils/diagnostics.ts': 'measures the project for a problem report',
  'utils/project-diff-apply.ts': 'applies changes from another copy'
}

it('every file that reads the codes filters them or has a reason not to', () => {
  const root = join(__dirname, '../../src/renderer')
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))
  const unfiltered = files.filter((f) => {
    const body = readFileSync(join(root, f), 'utf8')
    return /useCodeStore/.test(body) && /\.codes\b|flatCodes/.test(body) && !/system-codes'/.test(body)
  }).map((f) => relative(root, join(root, f)).replace(/\\/g, '/'))
  expect(unfiltered.sort()).toEqual(Object.keys(SEES_EVERY_CODE).sort())
})
