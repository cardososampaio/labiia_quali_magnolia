// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { i18n } from '../../src/renderer/i18n'
import type { Code, PlainTextSelection, Query, QDASet, TextSource } from '../../src/renderer/models/types'
import { emptyDocumentFilter, resolveDocGraph, resolveGraphCaseScope, type DConn, type DNode, type DocumentFilterState } from '../../src/renderer/utils/document-graph'
import { DocumentSelector, graphFromFilter } from '../../src/renderer/components/DocumentSelector/DocumentSelector'
import { QueryBuilderWindow } from '../../src/renderer/components/QueryBuilder/QueryBuilderWindow'
import { documentsSummary } from '../../src/renderer/components/Analysis/documents-filter'
import { describeQuery } from '../../src/renderer/app/query-description'
import { buildQueryBuilderInitData } from '../../src/renderer/utils/build-query-builder-init-data'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { runQueryLive, useQueryStore } from '../../src/renderer/stores/query-store'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { currentCaseData } from '../../src/renderer/labiia/cases/current'
import { describeCaseFilter } from '../../src/renderer/labiia/cases/describe'
import { caseChoiceKey } from '../../src/renderer/labiia/cases/from-scope'
import { scopeOfCases } from '../../src/renderer/labiia/cases/scope'
import { setCaseRole } from '../../src/renderer/labiia/cases/edit'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'

// "Only what these people say", chosen in the Document Selector: the query it
// gives, the words that name it, and the boxes on screen. A focus group, an
// interview that is all Ana's but for the questions, and a law no one speaks in.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const codes: Code[] = [
  code('X', 'Saúde'),
  { ...code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana'), code('BIA', 'Bia'), code('CAIO', 'Caio'), code('MOD', 'Moderadora')]), isCodable: false }
]
const GROUP = 'M: Como foi? Ana: O posto 😀 fechou. Bia: Foi longe. Caio: Muito longe.'
const INTERVIEW = 'Quando? Em maio, no posto.'
const LAW = 'Lei do posto.'
const contents: Record<string, string> = { GROUP, INTERVIEW, LAW }
let n = 0
const sel = (text: string, part: string, ...codeGuids: string[]): PlainTextSelection => {
  const start = [...text.slice(0, text.indexOf(part))].length
  const guid = `S${++n}`
  return { guid, startPosition: start, endPosition: start + [...part].length, codings: codeGuids.map((c, i) => ({ guid: `${guid}-${i}`, codeGuid: c })) } as PlainTextSelection
}
const sources = (): TextSource[] => [
  { guid: 'GROUP', name: 'Grupo.txt', sourceType: 'text', selections: [
    sel(GROUP, 'Como foi?', 'MOD'), sel(GROUP, 'O posto 😀 fechou.', 'ANA'), sel(GROUP, 'Foi longe.', 'BIA'), sel(GROUP, 'Muito longe.', 'CAIO'),
    sel(GROUP, 'Como', 'X'), sel(GROUP, 'posto 😀', 'X'), sel(GROUP, 'longe', 'X'), sel(GROUP, 'Muito', 'X')
  ] },
  { guid: 'INTERVIEW', name: 'Entrevista.txt', sourceType: 'text', selections: [sel(INTERVIEW, 'Quando?', 'MOD'), sel(INTERVIEW, 'Quando', 'X'), sel(INTERVIEW, 'posto', 'X')] },
  { guid: 'LAW', name: 'Lei.txt', sourceType: 'text', selections: [sel(LAW, 'posto', 'X')] }
] as unknown as TextSource[]

const value = (guid: string, categoryGuid: string, v: string, ...memberCodeGuids: string[]): QDASet =>
  ({ guid, name: v, categoryGuid, value: v, memberSourceGuids: [], memberCodeGuids }) as QDASet
const tags = (): QDASet[] => [
  value('F', 'G', 'F', 'ANA'), value('M', 'G', 'M', 'BIA', 'CAIO'),
  value('a30', 'I', '30', 'ANA'), value('a35', 'I', '35', 'BIA'), value('a40', 'I', '40', 'MOD'), value('a50', 'I', '50', 'CAIO'),
  // A characteristic only documents have: not one to choose cases by.
  { guid: 'D', name: 'Ata', categoryGuid: 'T', value: 'Ata', memberSourceGuids: ['LAW'], memberCodeGuids: [] } as unknown as QDASet
]
const categories = [{ guid: 'G', name: 'Gênero' }, { guid: 'I', name: 'Idade', type: 'numeric' as const }, { guid: 'T', name: 'Tipo de fonte' }]
const state = () => ({ ...EMPTY_DATA, cases: {
  ANA: { codeGuid: 'ANA', role: 'participant' as const, aliases: [], wholeSourceGuids: ['INTERVIEW'] },
  BIA: { codeGuid: 'BIA', role: 'participant' as const, aliases: [], wholeSourceGuids: [] },
  CAIO: { codeGuid: 'CAIO', role: 'participant' as const, aliases: [], wholeSourceGuids: [] },
  MOD: { codeGuid: 'MOD', role: 'moderator' as const, aliases: ['M'], wholeSourceGuids: [] }
} })

const api = { platform: 'win32', sendPreviewToMain: vi.fn(), sendQueryToMain: vi.fn(), sendSaveQueryToMain: vi.fn(), askConfirm: vi.fn(async () => true) }

beforeEach(async () => {
  Object.assign(window, { api })
  vi.clearAllMocks()
  await i18n.changeLanguage('pt-BR')
  useQueryStore.getState().clearAll()
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes(codes)
  useTagStore.setState({ tags: tags(), categories })
  useDocumentStore.setState({ sources: sources(), sourceContents: contents, folders: [], sourceFolder: {} })
  useLabiiaState.setState({ data: state(), events: [], inEffect: [] })
})

const X = { type: 'code', codeGuid: 'X' } as const
const box = (id: string, more: Partial<DNode> = {}): DNode => ({ id, kind: 'case', x: 0, y: 0, ...more })
const docsBox = (id: string, ...docGuids: string[]): DNode => ({ id, kind: 'docs', x: 0, y: 0, docGuids })
const women = box('F', { caseMode: 'attribute', tagCategoryGuid: 'G', tagGuid: 'F' })
type Graph = { nodes: DNode[]; conns: DConn[] }
const graph = (nodes: DNode[], ops?: DNode['setOps']): Graph => ops
  ? { nodes: [...nodes, { id: 'OP', kind: 'setOp', x: 0, y: 0, setOps: ops }, { id: 'result', kind: 'result', x: 0, y: 0 }],
    conns: [...nodes.map((b, i) => ({ id: `c${i}`, from: b.id, to: 'OP', toPort: i })), { id: 'r', from: 'OP', to: 'result', toPort: 0 }] }
  : { nodes: [...nodes, { id: 'result', kind: 'result', x: 0, y: 0 }], conns: [{ id: 'r', from: nodes[0].id, to: 'result', toPort: 0 }] }
const queryOf = (g: Graph): Query => ({ documentFilter: { graph: g }, codeCondition: X })
const found = (q: Query): string[] => runQueryLive(q).results.map((r) => `${r.sourceGuid}:${r.matchedText}`)

describe('a query of code X, only in what some cases say', () => {
  it('finds the passages of the cases with a characteristic', () => {
    expect(found(queryOf(graph([women])))).toEqual(['GROUP:posto 😀', 'INTERVIEW:posto'])
  })

  it('works with document boxes: and, or, without', () => {
    expect(found(queryOf(graph([women, docsBox('D', 'GROUP')], ['intersect'])))).toEqual(['GROUP:posto 😀'])
    expect(found(queryOf(graph([women, docsBox('D', 'LAW')], ['union'])))).toEqual(['GROUP:posto 😀', 'INTERVIEW:posto', 'LAW:posto'])
    expect(found(queryOf(graph([women, docsBox('D', 'INTERVIEW')], ['subtract'])))).toEqual(['GROUP:posto 😀'])
    // Everything without what they say: the documents stay.
    expect(found(queryOf(graph([docsBox('D', 'GROUP', 'INTERVIEW', 'LAW'), women], ['subtract']))))
      .toEqual(['GROUP:Como', 'GROUP:longe', 'GROUP:Muito', 'INTERVIEW:Quando', 'LAW:posto'])
  })

  it('chooses numbers of a characteristic between two values', () => {
    const age = box('I', { caseMode: 'attribute', tagCategoryGuid: 'I', tagGuid: 'a30', tagGuid2: 'a40', betweenMode: 'between' })
    // Ana (30), Bia (35) and whoever moderates (40); not Caio (50).
    expect(found(queryOf(graph([age])))).toEqual(['GROUP:Como', 'GROUP:posto 😀', 'GROUP:longe', 'INTERVIEW:Quando', 'INTERVIEW:posto'])
    expect(found(queryOf(graph([{ ...age, betweenMode: 'not-between' }])))).toEqual(['GROUP:Muito'])
  })

  it('is live: a saved query takes in a case given the characteristic later', () => {
    const saved = queryOf(graph([women]))
    expect(found(saved)).toHaveLength(2)
    useTagStore.setState({ tags: tags().map((t) => (t.guid === 'F' ? { ...t, memberCodeGuids: ['ANA', 'CAIO'] } : t)) })
    expect(found(saved)).toEqual(['GROUP:posto 😀', 'GROUP:Muito', 'INTERVIEW:posto'])
  })

  it('runs again when a case changes part in the conversation', async () => {
    useQueryStore.getState().setComplexQuery(queryOf(graph([box('P', { caseMode: 'participants' })])))
    await vi.waitFor(() => expect(useQueryStore.getState().results).toHaveLength(4))
    setCaseRole(['CAIO'], 'moderator')
    await vi.waitFor(() => expect(useQueryStore.getState().results).toHaveLength(3))
  })

  it('finds no document when the chosen cases say nothing, not every document', () => {
    expect(found(queryOf(graph([box('A', { caseGuids: ['gone'] })])))).toEqual([])
  })

  it('gives the same results in the query worker, which has no project of its own', async () => {
    const scope = scopeOfCases(currentCaseData(), ['ANA'])
    const query: Query = { documentFilter: { sourceGuids: Object.keys(scope), caseScope: scope }, codeCondition: X }
    const posted: unknown[] = []
    const post = vi.spyOn(self, 'postMessage').mockImplementation((m: unknown) => { posted.push(m) })
    await import('../../src/renderer/workers/query-worker')
    const request = structuredClone({
      id: 1, query,
      data: { sources: useDocumentStore.getState().sources, sourceContents: contents, codes: useCodeStore.getState().flatCodes(), tags: tags(), sourceFolder: {}, folders: [] }
    })
    // The window's stores are emptied: the worker must not read them.
    useCodeStore.setState({ codes: [] })
    useLabiiaState.setState({ data: EMPTY_DATA })
    ;(self.onmessage as (e: MessageEvent) => void)({ data: request } as MessageEvent)
    post.mockRestore()
    expect(structuredClone(posted[0])).toMatchObject({ id: 1, results: [{ matchedText: 'posto 😀' }, { matchedText: 'posto' }] })
  })
})

describe('a query made by clicking a number', () => {
  const run = (documentFilter: Query['documentFilter']) =>
    executeQuery({ documentFilter, codeCondition: X }, useDocumentStore.getState().sources, contents, useCodeStore.getState().flatCodes(), useTagStore.getState().tags)
      .map((r) => `${r.sourceGuid}:${r.matchedText}`)
  const heard = (g: Graph) => {
    const data = { sources: useDocumentStore.getState().sources, tags: tags(), tagMembers: {}, folders: [], sourceFolder: {}, respondentTagMembers: {}, questionTagMembers: {}, labiia: currentCaseData() }
    return { sourceGuids: resolveDocGraph(g.nodes, g.conns, data), caseScope: resolveGraphCaseScope(g, data) }
  }

  /** What a query finds, and what it finds once its filter is drawn as boxes. */
  const unchanged = (filter: DocumentFilterState) => {
    const drawn = graphFromFilter(filter, tags(), 'intersect', currentCaseData())!
    expect(run(heard(drawn))).toEqual(run(filter))
    expect(heard(drawn).sourceGuids).toEqual(filter.sourceGuids)
    // Drawn twice it is one and the same choice, so opening it is not an unsaved change.
    expect(caseChoiceKey(drawn)).toEqual(caseChoiceKey(graphFromFilter(filter, tags(), 'intersect', currentCaseData())!))
  }
  const clicked = (make: () => Graph) => {
    const { sourceGuids, caseScope } = heard(make())
    unchanged({ ...emptyDocumentFilter(), sourceGuids, caseScope })
  }

  it('keeps its speech when drawn as boxes: one case', () => clicked(() => graph([box('A', { caseGuids: ['ANA'] })])))
  it('keeps a whole document beside one case', () => clicked(() => graph([box('A', { caseGuids: ['BIA'] }), docsBox('D', 'LAW')], ['union'])))
  it('keeps everything but the moderation', () => clicked(() => graph([docsBox('D', 'GROUP', 'INTERVIEW', 'LAW'), box('M', { caseMode: 'moderators' })], ['subtract'])))
  it('keeps a filter on documents too', () => unchanged({ ...emptyDocumentFilter(), sourceGuids: ['GROUP'], caseScope: { GROUP: { cases: ['ANA'] } } }))
})

describe('the query in words', () => {
  const words = (q: Query) => describeQuery(q, useCodeStore.getState().findCode, useDocumentStore.getState().sources, useTagStore.getState().tags)

  it('says whose speech it reads', () => {
    expect(words(queryOf(graph([women])))).toBe('Saúde, nas falas de casos com Gênero = F')
    expect(words(queryOf(graph([box('P', { caseMode: 'participants' })])))).toBe('Saúde, nas falas dos participantes')
    expect(words(queryOf(graph([docsBox('D', 'GROUP'), box('M', { caseMode: 'moderators' })], ['subtract'])))).toBe('Saúde EM Grupo.txt, sem as falas da moderação')
    expect(words(queryOf(graph([box('A', { caseGuids: ['ANA', 'BIA'] })])))).toBe('Saúde, nas falas de Ana e Bia')
    const age = box('I', { caseMode: 'attribute', tagCategoryGuid: 'I', tagGuid: 'a30', tagGuid2: 'a40', betweenMode: 'between' })
    expect(words(queryOf(graph([age])))).toBe('Saúde, nas falas de casos com Idade entre 30 e 40')
  })

  it('says it for a clicked number, which has no boxes', () => {
    const of = (...guids: string[]) => {
      const caseScope = scopeOfCases(currentCaseData(), guids)
      return describeCaseFilter({ caseScope }, { labiia: currentCaseData(), tags: [], categories: [] })
    }
    expect(of('ANA')).toBe('nas falas de Ana')
    expect(of('ANA', 'BIA', 'CAIO')).toBe('nas falas dos participantes')
    expect(describeCaseFilter({ caseScope: { GROUP: { cases: ['ANA', 'BIA', 'CAIO'], rest: true } } }, { labiia: currentCaseData(), tags: [], categories: [] }))
      .toBe('sem as falas de Moderadora')
  })

  it('tells in the documents summary that speech is left out', () => {
    expect(documentsSummary(2, 3, { graph: graph([women]) })).toContain('recorte por casos')
    // A Case box wired to nothing changes nothing.
    const loose = graph([docsBox('D', 'LAW')])
    expect(documentsSummary(1, 3, { graph: { ...loose, nodes: [...loose.nodes, women] } })).not.toContain('casos')
  })
})

describe('on screen', () => {
  let root: Root
  let host: HTMLElement
  let filter: DocumentFilterState

  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  // Kept from one drawing to the next, as the windows keep them.
  const folders: never[] = []
  const none = {}

  function Selector({ initial, noCases }: { initial: DocumentFilterState; noCases?: boolean }) {
    const [value, setValue] = useState(initial)
    filter = value
    return createElement(DocumentSelector, {
      flatFilter: 'union' as const, sources: useDocumentStore.getState().sources, tags: useTagStore.getState().tags, categories,
      folders, sourceFolder: none, tagMembers: none, respondentTagMembers: none, questionTagMembers: none, surveyEntityLabels: none,
      filter: value, onChange: setValue, noCases
    })
  }
  const show = (nodes?: DNode[], noCases?: boolean) =>
    act(() => root.render(createElement(Selector, { initial: { ...emptyDocumentFilter(), ...(nodes ? { graph: graph(nodes) } : {}) }, noCases })))
  const paletteButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent === '+ Caso')
  const boxes = () => host.querySelectorAll('[data-selector-node]')
  const checkbox = (name: string) => host.querySelector(`label[title="${name}"] input`) as HTMLInputElement
  const drop = async (cases: { guid: string; name: string }[]) => {
    const event = new Event('drop', { bubbles: true, cancelable: true })
    const dataTransfer = { types: ['application/x-labiia-cases'], getData: (t: string) => (t === 'application/x-labiia-cases' ? JSON.stringify(cases) : '') }
    Object.assign(event, { dataTransfer, clientX: 100, clientY: 100 })
    await act(async () => { host.querySelector('[data-selector-node]')!.parentElement!.parentElement!.dispatchEvent(event) })
  }

  it('offers the box only when the project has cases, and never to a tool that reads whole documents', () => {
    show()
    expect(paletteButton()).toBeDefined()
    show(undefined, true)
    expect(paletteButton()).toBeUndefined()
    act(() => { useCodeStore.getState().setCodes([code('X', 'Saúde')]) })
    show()
    expect(paletteButton()).toBeUndefined()
  })

  it('chooses a case from its list and shows which documents are read in part', async () => {
    show([box('dn1', { caseGuids: [] })])
    expect(host.textContent).toContain('0 caso · 0 documento')
    await act(async () => checkbox('Ana').click())
    expect(filter.graph?.nodes.find((x) => x.id === 'dn1')?.caseGuids).toEqual(['ANA'])
    expect(filter.sourceGuids).toEqual(['GROUP', 'INTERVIEW'])
    expect(host.textContent).toContain('1 caso · 2 documentos')
    expect(host.textContent).toContain('só a fala de Ana')
  })

  it('takes cases dragged from their panel, and ignores them where cases are not read', async () => {
    show([{ id: 'dn1', kind: 'allDocs', x: 0, y: 0 }])
    await drop([{ guid: 'BIA', name: 'Bia' }])
    expect(filter.graph?.nodes.filter((x) => x.kind === 'case').map((x) => x.caseGuids)).toEqual([['BIA']])
    act(() => root.unmount())
    root = createRoot(host)
    show([{ id: 'dn1', kind: 'allDocs', x: 0, y: 0 }], true)
    await drop([{ guid: 'BIA', name: 'Bia' }])
    expect(boxes()).toHaveLength(2)
  })

  it('offers only the characteristics that cases have', () => {
    show([box('dn1', { caseMode: 'attribute' })])
    const options = [...host.querySelectorAll('select[aria-label] option')].map((o) => o.textContent)
    expect(options).toContain('Gênero')
    expect(options).not.toContain('Tipo de fonte')
    expect(options).not.toContain('Ata')
  })

  it('says when the cases of a saved graph are gone', () => {
    show([box('dn1', { caseGuids: ['ANA', 'gone'] })])
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('1 caso escolhido não existe mais')
  })

  it('keeps the speech of a clicked number when the Query Builder opens it', async () => {
    const caseScope = scopeOfCases(currentCaseData(), ['ANA'])
    const query: Query = { documentFilter: { sourceGuids: Object.keys(caseScope), caseScope }, codeCondition: X }
    useQueryStore.setState({ currentQuery: query, isActive: true })
    const initData = buildQueryBuilderInitData({ editCurrentQuery: true })
    expect(initData.labiia?.cases.map((c) => c.name)).toEqual(['Ana', 'Bia', 'Caio', 'Moderadora'])
    await act(async () => { root.render(createElement(QueryBuilderWindow, { initData, inTab: { onClose: () => undefined, onSaved: () => undefined } })) })
    const [sent] = api.sendPreviewToMain.mock.lastCall!
    expect(found(sent as Query)).toEqual(['GROUP:posto 😀', 'INTERVIEW:posto'])
    expect(host.textContent).toContain('recorte por casos')
    expect(host.querySelector('label[title="Ana"]')).not.toBeNull()
  })
})
