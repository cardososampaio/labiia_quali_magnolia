// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Code, Project, TextSource } from '../../src/renderer/models/types'
import { addCodes, moveCodes, removeCodes } from '../../src/renderer/labiia/merge/code-tree'
import { SYSTEM_ROOT_GUID, familyOf } from '../../src/renderer/labiia/system-codes'
import { labiiaData, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { subjectsOf } from '../../src/renderer/labiia/attributes/subjects'
import { MergeReviewWindow } from '../../src/renderer/components/Merge/MergeReviewWindow'
import { useMergeReviewStore } from '../../src/renderer/stores/merge-review-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { t } from '../../src/renderer/i18n'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const code = (guid: string, children: Code[] = [], name = guid): Code => ({ guid, name, isCodable: true, children }) as Code
type Shape = (string | Record<string, Shape>)[]
const shape = (codes: Code[]): Shape => codes.map((c) => (c.children.length ? { [c.guid]: shape(c.children) } : c.guid))

describe('codes from another copy', () => {
  it('come under the code they are under there, once each', () => {
    const child = code('CHILD')
    const parent = code('PARENT', [child])
    expect(shape(addCodes([code('A')], [{ code: parent, parentGuid: null }, { code: child, parentGuid: 'PARENT' }]))).toEqual(['A', { PARENT: ['CHILD'] }])
    expect(shape(addCodes([code('A')], [{ code: child, parentGuid: 'A' }]))).toEqual([{ A: ['CHILD'] }])
    // The parent was not brought.
    expect(shape(addCodes([code('A')], [{ code: child, parentGuid: 'PARENT' }]))).toEqual(['A', 'CHILD'])
    expect(shape(addCodes([code('A')], [{ code: code('A'), parentGuid: null }]))).toEqual(['A'])
  })

  it('never disappear when moved', () => {
    const tree = [code('A', [code('B')]), code('C')]
    expect(shape(moveCodes(tree, [{ guid: 'B', to: 'NOT-HERE' }]))).toEqual([{ A: ['B'] }, 'C'])
    expect(shape(moveCodes(tree, [{ guid: 'A', to: 'B' }]))).toEqual([{ A: ['B'] }, 'C'])
    // Two codes that trade places, whichever is listed first.
    expect(shape(moveCodes(tree, [{ guid: 'A', to: 'B' }, { guid: 'B', to: null }]))).toEqual(['C', { B: ['A'] }])
  })

  it('leave their subcodes when only they are removed', () => {
    const tree = [code('A', [code('B', [code('D')]), code('E')]), code('C')]
    expect(shape(removeCodes(tree, new Set(['A', 'B'])))).toEqual(['D', 'E', 'C'])
  })
})

// Two researchers worked on copies of the same project. Both made a case for
// Ana, each by themselves; the other one also has Bia, a record with
// evidence, and a passage of video.
const TEXT = 'Ana fala da escola. Bia fala da rua.'
const doc = (selections: unknown[]): TextSource => ({ guid: 'DOC', name: 'Grupo', sourceType: 'text', selections }) as unknown as TextSource
const video = (selections: unknown[]): TextSource => ({ guid: 'VIDEO', name: 'Vídeo', sourceType: 'video', selections }) as unknown as TextSource
const at = (guid: string, start: number, end: number, ...codes: string[]) =>
  ({ guid, startPosition: start, endPosition: end, codings: codes.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c, creationDateTime: '2020-01-01T00:00:00Z' })) })
const cases = (...list: Code[]): Code => ({ ...code(SYSTEM_ROOT_GUID.cases, list, 'Casos'), isCodable: false })
const evidence = { sourceGuid: 'DOC', selectionGuid: 'T-REC', start: 12, end: 18, text: 'escola' }
const base = { origin: '', users: [], notes: [], tagCategories: [{ guid: 'SEXO', name: 'Sexo', type: 'text' }] }

const theirs = {
  ...base, name: 'Theirs',
  codes: [
    code('TEMA', [code('SUB')]),
    cases(code('ANA-T', [], 'ana'), code('BIA', [], 'Bia')),
    { ...code(SYSTEM_ROOT_GUID.records, [code('POL', [], 'Política')], 'Fichas'), isCodable: false }
  ],
  sources: [
    doc([at('T-ANA', 0, 19, 'ANA-T'), at('T-BIA', 20, 36, 'BIA'), at('T-REC', 12, 18, 'POL')]),
    video([{ ...at('T-VID', 0, 0, 'TEMA'), timeRange: { startTime: 5, endTime: 9 } }])
  ],
  sets: [{ guid: 'F', name: 'Sexo:F', categoryGuid: 'SEXO', value: 'F', memberSourceGuids: [], memberCodeGuids: ['ANA-T', 'BIA'] }],
  labiiaState: {
    format: 1,
    cases: { 'ANA-T': { role: 'participant', aliases: ['P1'], wholeSourceGuids: [] }, BIA: { role: 'moderator', aliases: [], wholeSourceGuids: ['DOC', 'ELSEWHERE'] } },
    // Ana has a value there; the document and someone gone have a reason instead.
    attributeMeta: { SEXO: { cardinality: 'one', description: 'Declarado', absent: { 'document\u0000DOC': 'notApplicable', 'case\u0000ANA-T': 'missing', 'case\u0000GONE': 'missing' } } },
    recordTypes: [{ guid: 'TYPE', name: 'Política', codeGuid: 'POL', fields: [] }],
    records: [{ guid: 'REC', typeGuid: 'TYPE', about: { kind: 'case', codeGuid: 'ANA-T' }, values: {}, evidence: [evidence], createdAt: '', origin: 'manual' }],
    linkTypes: [{ guid: 'LT', name: 'x', direction: 'none' }],
    links: [
      { guid: 'L1', typeGuid: 'LT', from: { kind: 'case', guid: 'ANA-T' }, to: { kind: 'code', guid: 'TEMA' }, createdAt: '' },
      { guid: 'L2', typeGuid: 'LT', from: { kind: 'code', guid: 'TEMA' }, to: { kind: 'code', guid: 'SUB' }, createdAt: '' }
    ],
    redaction: { sensitiveCodeGuids: ['TEMA'], terms: [] }
  }
} as unknown as Project

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

async function openReview() {
  ;(window as unknown as { api: unknown }).api = {
    readQdpxForCompare: async () => ({ ...theirs, sourceContents: { DOC: TEXT, VIDEO: '' }, filePath: 'C:/t.qdpx' }), readCompareBinary: vi.fn()
  }
  await useMergeReviewStore.getState().openCompare('C:/t.qdpx')
  expect(useMergeReviewStore.getState().error).toBeNull()
  const host = document.createElement('div')
  const root = createRoot(host)
  act(() => root.render(createElement(MergeReviewWindow, { onClose: () => {} })))
  const section = (label: string) => [...host.querySelectorAll('[aria-pressed]')].find((e) => e.textContent!.startsWith(label)) as HTMLElement | undefined
  const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent!.startsWith(label))!
  return { host, section, button, click: (e: HTMLElement) => act(() => e.click()), close: () => act(() => root.unmount()) }
}

beforeEach(() => {
  useProjectStore.getState().loadProject({
    name: 'Mine', origin: '', users: [], filePath: 'C:/m.qdpx',
    labiiaState: { cases: { 'ANA-M': { role: 'participant', aliases: ['ANA'] } } }
  })
  useDocumentStore.setState({ sources: [doc([at('M-ANA', 0, 19, 'ANA-M')]), video([])], sourceContents: { DOC: TEXT, VIDEO: '' }, folders: [], sourceFolder: {} })
  useCodeStore.getState().setCodes([code('TEMA'), cases(code('ANA-M', [], 'Ana'))])
  useTagStore.setState({ categories: [...base.tagCategories] as never, tags: [] })
  useMergeReviewStore.getState().reset()
})

describe('cases, records and relations from another copy', () => {
  it('are reviewed in sections of their own, never among the codes', async () => {
    const r = await openReview()
    expect(r.section('Codes')!.textContent).toBe('Codes0/2')
    expect(r.host.textContent).not.toContain('Casos')
    expect(r.section('Cases')!.textContent).toBe('Cases1/3')
    expect(r.section('Records')!.textContent).toBe('Records0/2')
    expect(r.section('Relations')!.textContent).toBe('Relations0/2')
    r.click(r.section('Cases')!)
    expect(r.host.textContent).toContain('same person as Ana here')
    r.close()
  })

  it('come whole: joined by name, with their passages, characteristics and evidence', async () => {
    const r = await openReview()
    for (const label of ['Codes', t('merge.cat.tags'), t('merge.cat.tagCategories'), 'Cases', 'Records', 'Relations', 'Codings']) {
      const s = r.section(label)
      if (!s) throw new Error(label)
      r.click(s); r.click(r.button('Select All'))
    }
    act(() => r.button('Apply').click())
    await flush()
    r.close()

    const codes = useCodeStore.getState().codes
    // "Select All" keeps what only this copy has, and Ana is one person.
    expect(shape(codes)).toEqual([{ TEMA: ['SUB'] }, { [SYSTEM_ROOT_GUID.cases]: ['ANA-M', 'BIA'] }, { [SYSTEM_ROOT_GUID.records]: ['POL'] }])
    expect(labiiaData().cases).toEqual({
      'ANA-M': { codeGuid: 'ANA-M', role: 'participant', aliases: ['ANA', 'P1'], wholeSourceGuids: [] },
      BIA: { codeGuid: 'BIA', role: 'moderator', aliases: [], wholeSourceGuids: ['DOC'] }
    })
    expect(subjectsOf('F')).toEqual([{ kind: 'case', codeGuid: 'ANA-M' }, { kind: 'case', codeGuid: 'BIA' }])
    // Why there is no value points at the people of this copy.
    expect(labiiaData().attributeMeta.SEXO).toEqual({
      cardinality: 'one', description: 'Declarado', absent: { 'document\u0000DOC': 'notApplicable', 'case\u0000ANA-M': 'missing' }
    })
    expect(labiiaData().redaction.sensitiveCodeGuids).toEqual(['TEMA'])
    expect(labiiaData().links.map((l) => [l.from.guid, l.to.guid])).toEqual([['ANA-M', 'TEMA'], ['TEMA', 'SUB']])
    expect(labiiaData().linkTypes.map((t) => t.guid)).toEqual(['LT'])

    const [text, clip] = useDocumentStore.getState().sources
    expect(text.selections.map((s) => [s.startPosition, s.codings.map((c) => c.codeGuid)])).toEqual([[0, ['ANA-M']], [20, ['BIA']], [12, ['POL']]])
    expect(labiiaData().records[0].about).toEqual({ kind: 'case', codeGuid: 'ANA-M' })
    expect(text.selections.some((s) => s.guid === labiiaData().records[0].evidence[0].selectionGuid)).toBe(true)
    // A stretch of video keeps its times, and a coding its date.
    expect(clip.selections[0].timeRange).toEqual({ startTime: 5, endTime: 9 })
    expect(clip.selections[0].codings[0].creationDateTime).toBe('2020-01-01T00:00:00Z')
    expect(useLabiiaState.getState().events.map((e) => [e.action, e.origin])).toEqual([['merged', 'merge']])
  })

  it('stay two people when the researcher says so', async () => {
    const r = await openReview()
    r.click(r.section('Cases')!)
    r.click(r.button('Keep apart'))
    r.click(r.button('Select All'))
    act(() => r.button('Apply').click())
    await flush()
    r.close()
    expect(shape(useCodeStore.getState().codes)).toEqual(['TEMA', { [SYSTEM_ROOT_GUID.cases]: ['ANA-M', 'ANA-T', 'BIA'] }])
    expect(labiiaData().cases['ANA-M'].aliases).toEqual(['ANA'])
  })

  it('a record alone brings its type, its case and its evidence', async () => {
    const r = await openReview()
    act(() => { useMergeReviewStore.getState().toggle('labiia', 'REC'); useMergeReviewStore.getState().toggleApart('ANA-T') })
    act(() => r.button('Apply').click())
    await flush()
    r.close()
    const { codes } = useCodeStore.getState()
    expect(familyOf('ANA-T', codes)).toBe('cases')
    expect(familyOf('POL', codes)).toBe('records')
    expect(familyOf('BIA', codes)).toBeNull()
    expect(labiiaData().recordTypes.map((t) => t.guid)).toEqual(['TYPE'])
    expect(useDocumentStore.getState().sources[0].selections.map((s) => s.codings.map((c) => c.codeGuid))).toEqual([['ANA-M'], ['POL']])
  })

  it('a coding of a case brings the case, so it never counts as the researcher\'s', async () => {
    const r = await openReview()
    const item = useMergeReviewStore.getState().diff!.codings.find((c) => c.sourceGuid === 'DOC')!
    act(() => useMergeReviewStore.getState().toggleCoding(`add::DOC::${item.onlyTheirs!.findIndex((i) => i.coding.codeGuid === 'BIA')}`))
    act(() => r.button('Apply').click())
    await flush()
    r.close()
    expect(familyOf('BIA', useCodeStore.getState().codes)).toBe('cases')
    expect(labiiaData().cases.BIA.role).toBe('moderator')
  })

  it('evidence at a passage this copy already has points at that passage', async () => {
    useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => (x.guid === 'DOC' ? doc([at('M-ANA', 0, 19, 'ANA-M'), at('M-HERE', 12, 18, 'TEMA')]) : x)) }))
    const r = await openReview()
    act(() => useMergeReviewStore.getState().toggle('labiia', 'REC'))
    act(() => r.button('Apply').click())
    await flush()
    r.close()
    expect(labiiaData().records[0].evidence[0]).toEqual({ ...evidence, selectionGuid: 'M-HERE' })
  })

  it('unticking a case here removes it, and nothing else', async () => {
    const r = await openReview()
    act(() => useMergeReviewStore.getState().toggle('labiia', 'ANA-M'))
    act(() => r.button('Apply').click())
    await flush()
    r.close()
    expect(labiiaData().cases).toEqual({})
    expect(useDocumentStore.getState().sources[0].selections).toEqual([])
    expect(useCodeStore.getState().findCode('TEMA')).toBeTruthy()
  })
})

it('a characteristic given to other rows of a spreadsheet shows as a difference', async () => {
  useTagStore.setState({ tags: [{ ...(theirs.sets[0]), memberCodeGuids: ['ANA-T', 'BIA'], memberSurveyRespondents: [{ sourceGuid: 'S', id: 'r1' }] }] as never })
  const r = await openReview()
  expect(useMergeReviewStore.getState().diff!.tags.map((i) => i.bucket)).toEqual(['bothDiffer'])
  r.close()
})
