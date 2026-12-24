// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import '../../src/renderer/i18n'
import {
  codeSegments, computeAgreement, matchCodes, matchDocuments, passagesFor, syncExtents,
  type CoderProject, type Measure
} from '../../src/renderer/components/Analysis/intercoder/intercoder-model'
import { openProjectCoder } from '../../src/renderer/components/Analysis/intercoder/load-coders'
import { divergencesFor, type Divergence } from '../../src/renderer/labiia/agreement/divergences'
import { finalsFor, moveByWord, type Choice } from '../../src/renderer/labiia/agreement/reconcile'
import { applyDecisions } from '../../src/renderer/labiia/agreement/apply'
import { loadOffered, offeredCoders, registerVirtualCoders } from '../../src/renderer/labiia/agreement/virtual-coders'
import { confirmDiscardingDecisions } from '../../src/renderer/labiia/agreement/pending'
import { ReconcileDialog } from '../../src/renderer/labiia/agreement/ReconcileDialog'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import type { Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Reconciling two copies of a project: what differs, and what each decision
// leaves coded in the open one.

const text = 'alfa beta gama delta epsilon zeta eta teta iota kapa lambda'
const code = (guid: string, name: string, children: Code[] = [], isCodable = true): Code => ({ guid, name, isCodable, color: '#123456', children })
const tree = () => [code('T', 'Tema'), code('U', 'Outro'), code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana')], false)]

const sel = (guid: string, start: number, end: number, ...codeGuids: string[]): PlainTextSelection => ({
  guid, startPosition: start, endPosition: end,
  codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c, creatingUser: 'u', creationDateTime: '2026-01-01T00:00:00Z' }))
})
const at = (word: string, extra = 0): [number, number] => [text.indexOf(word), text.indexOf(word) + word.length + extra]
const source = (guid: string, name: string, selections: PlainTextSelection[]): TextSource => ({ guid, name, sourceType: 'text', selections })

// The open project: agrees on "alfa", codes "gama" shorter, alone codes
// "eta" with another code, and both it and a case code "kapa".
const mine = () => [
  source('D', 'Entrevista', [
    sel('a1', ...at('alfa'), 'T'),
    sel('a2', ...at('gama'), 'T'),
    sel('a3', ...at('eta teta'), 'U'),
    sel('a4', ...at('kapa'), 'T', 'ANA')
  ]),
  source('E', 'Diário', [sel('a5', 0, 4, 'T')])
]
const theirs = (): CoderProject => ({
  id: 'B', label: 'Bia', fileName: 'bia.qdpx', filePath: 'bia.qdpx', codes: [code('T', 'Tema'), code('U', 'Outro'), code('N', 'Novo')],
  sources: [
    source('D', 'Entrevista', [
      sel('b1', ...at('alfa'), 'T'),
      sel('b2', ...at('gama delta'), 'T'),
      sel('b3', ...at('kapa'), 'T'),
      sel('b4', ...at('lambda'), 'N')
    ]),
    source('E', 'Diário', [])
  ],
  sourceContents: { D: text, E: 'Outro texto neste arquivo.' }
})

function load(sources = mine(), codes = tree(), contents: Record<string, string> = { D: text, E: 'Um diário.' }) {
  useProjectStore.setState({ creatingUserGUID: 'eu', filePath: null, checkoutMarker: null, newerFormat: null, isDirty: false } as never)
  useDocumentStore.setState({ sources, sourceContents: contents })
  useCodeStore.getState().setCodes(codes)
  loadLabiiaState(undefined)
  startUndoAfresh()
}

function found(other = theirs(), measure: Measure = 'characters') {
  const coders = [openProjectCoder(), other]
  const docs = matchDocuments(coders)
  const codes = matchCodes(coders)
  const extents = Object.fromEntries(docs.map((d) => [d.key, syncExtents(coders.find((p) => d.members[p.id])!, d)]))
  const results = computeAgreement({ projects: coders, docs, codes, extents, threshold: 0.9 })
  const compared = docs.filter((d) => results.docKeys.includes(d.key))
  return { coders, docs: compared, codes, results, list: divergencesFor(coders, compared, codes, measure, 0.9) }
}

const words = (d: Divergence) => d.byCoder.map((l) => (l ?? []).map((x) => text.slice(x.sel.startPosition, x.sel.endPosition)))
const summary = (list: Divergence[]) => list.map((d) => [d.code.name, words(d)])
const codedWords = (codeGuid: string, sourceGuid = 'D') => useDocumentStore.getState().sources.find((s) => s.guid === sourceGuid)!
  .selections.filter((s) => s.codings.some((c) => c.codeGuid === codeGuid))
  .map((s) => text.slice(s.startPosition, s.endPosition)).sort()

beforeEach(() => load())

const expected = [
  ['Tema', [['gama'], ['gama delta']]],
  ['Outro', [['eta teta'], []]],
  ['Novo', [[], ['lambda']]]
]

describe('what differs', () => {
  it('lists exactly the passages the two copies coded differently', () => {
    const { list, docs } = found()
    expect(summary(list)).toEqual(expected)
    // The diary's text differs between the files, and the case never enters.
    expect(docs.map((d) => d.name)).toEqual(['Entrevista'])
    expect(list.every((d) => d.code.name !== 'Ana')).toBe(true)
  })

  it('is the same list the pair’s passages give, for both measures', () => {
    for (const measure of ['characters', 'segments'] as const) {
      const { coders, docs, codes, list } = found(theirs(), measure)
      const pair = codes.flatMap((c) => {
        const [a, b] = codeSegments(coders, docs[0], c)
        return passagesFor(a, b, measure, 0.9).filter((p) => !p.agreed).map((p) => `${c.name} ${p.start}-${p.end}`)
      })
      expect(list.map((d) => `${d.code.name} ${d.start}-${d.end}`)).toEqual(pair)
    }
  })

  it('takes three coders together: one passage, agreed only if everyone did the same', () => {
    const third = { ...theirs(), id: 'C', label: 'Caio' }
    const coders = [openProjectCoder(), theirs(), third]
    const list = divergencesFor(coders, matchDocuments(coders).slice(0, 1), matchCodes(coders), 'characters', 0.9)
    expect(summary(list)[0]).toEqual(['Tema', [['gama'], ['gama delta'], ['gama delta']]])
    expect(list).toHaveLength(3)
  })
})

describe('the limits a decision gives', () => {
  it('joins, keeps the shared part, or takes one coder’s', () => {
    const [d] = found().list
    const spans = (c: Choice) => finalsFor(d, c)?.map((f) => text.slice(f.startPosition, f.endPosition))
    expect(spans({ kind: 'union' })).toEqual(['gama delta'])
    expect(spans({ kind: 'intersection' })).toEqual(['gama'])
    expect(spans({ kind: 'coder', coder: 1 })).toEqual(['gama delta'])
    expect(spans({ kind: 'remove' })).toEqual([])
  })

  it('offers nothing a coder did not do', () => {
    const [, alone] = found().list
    expect(finalsFor(alone, { kind: 'coder', coder: 1 })).toBeNull()
    expect(finalsFor(alone, { kind: 'union' })).toBeNull()
    expect(finalsFor(alone, { kind: 'intersection' })).toBeNull()
  })

  it('moves limits word by word', () => {
    const points = Array.from('um dois, três')
    expect(moveByWord(points, 3, 'start', -1)).toBe(0)
    expect(moveByWord(points, 3, 'start', 1)).toBe(9)
    expect(moveByWord(points, 2, 'end', 1)).toBe(7)
    expect(moveByWord(points, 13, 'end', -1)).toBe(7)
  })
})

describe('writing the decisions', () => {
  const decide = (list: Divergence[], choices: (Choice | null)[], why = '') =>
    list.flatMap((divergence, i) => (choices[i] ? [{ divergence, choice: choices[i]!, justification: why }] : []))

  it('writes them all as one step, with an entry each in the history and no words of the text', () => {
    const { coders, list } = found()
    const before = useDocumentStore.getState().sources
    const codesBefore = useCodeStore.getState().codes
    const result = applyDecisions(decide(list, [{ kind: 'coder', coder: 1 }, { kind: 'remove' }, { kind: 'coder', coder: 1 }], 'conversamos'), coders, openProjectCoder(), true)!
    expect(result).toMatchObject({ applied: list.map((d) => d.id), blocked: 0, codesMade: ['Novo'] })
    expect(codedWords('T')).toEqual(['alfa', 'gama delta', 'kapa'])
    expect(codedWords('U')).toEqual([])
    const made = useCodeStore.getState().codes.find((c) => c.name === 'Novo')!
    expect(codedWords(made.guid)).toEqual(['lambda'])
    // The case on the same passage as a code stays.
    expect(codedWords('ANA')).toEqual(['kapa'])
    expect(useProjectStore.getState().isDirty).toBe(true)

    const { events } = useLabiiaState.getState()
    expect(events.map((e) => [e.scope, e.action, e.target?.name, e.counts?.added, e.counts?.removed, e.justification])).toEqual([
      ['reconcile', 'keep', 'Tema · Entrevista', 1, 1, 'conversamos'],
      ['reconcile', 'remove', 'Outro · Entrevista', 0, 1, 'conversamos'],
      ['reconcile', 'keep', 'Novo · Entrevista', 1, 0, 'conversamos']
    ])
    expect(events[0].after).toBe('Bia')
    expect(JSON.stringify(events)).not.toMatch(/gama|teta|lambda/)

    useUndoStore.getState().undo()
    expect(useDocumentStore.getState().sources).toBe(before)
    expect(useCodeStore.getState().codes).toBe(codesBefore)
    expect(useUndoStore.getState().canUndo()).toBe(false)
  })

  it('can be decided again, and writing what is already there adds no coding', () => {
    const { coders, list } = found()
    applyDecisions(decide(list, [{ kind: 'union' }]), coders, openProjectCoder(), true)
    const written = useDocumentStore.getState().sources
    applyDecisions(decide(list, [{ kind: 'union' }]), coders, openProjectCoder(), true)
    expect(useDocumentStore.getState().sources).toBe(written)
    applyDecisions(decide(list, [{ kind: 'intersection' }]), coders, openProjectCoder(), true)
    expect(codedWords('T')).toEqual(['alfa', 'gama', 'kapa'])
  })

  it('leaves out what needs a code that is not to be made', () => {
    const { coders, list } = found()
    const result = applyDecisions(decide(list, [null, null, { kind: 'coder', coder: 1 }]), coders, openProjectCoder(), false)!
    expect(result).toMatchObject({ applied: [], blocked: 1, codesMade: [] })
    expect(useCodeStore.getState().codes.some((c) => c.name === 'Novo')).toBe(false)
    expect(useLabiiaState.getState().events).toEqual([])
  })

  it('writes into a project that is not one of the coders only where the text is the same', () => {
    const two = [theirs(), { ...theirs(), id: 'C', label: 'Caio', sources: [source('D', 'Entrevista', [sel('c1', ...at('gama'), 'T')]), theirs().sources[1]] }]
    const list = () => divergencesFor(two, matchDocuments(two).slice(0, 1), matchCodes(two), 'characters', 0.9)
    const union = () => decide(list().filter((d) => d.code.name === 'Tema').slice(1, 2), [{ kind: 'union' }])

    load(mine(), tree(), { D: `Mudou. ${text}`, E: '' })
    expect(applyDecisions(union(), two, openProjectCoder(), true)).toMatchObject({ applied: [], blocked: 1 })
    load([mine()[1]])
    expect(applyDecisions(union(), two, openProjectCoder(), true)).toMatchObject({ applied: [], blocked: 1 })
    // Another copy of the document, under ids of its own.
    load([source('Z', 'Entrevista', [sel('z1', ...at('gama'), 'T'), sel('z2', ...at('iota'), 'T')])], tree(), { Z: text })
    expect(applyDecisions(union(), two, openProjectCoder(), true)).toMatchObject({ blocked: 0 })
    expect(codedWords('T', 'Z')).toEqual(['gama delta', 'iota'])
  })

  it('does not change a project open for reading only', () => {
    const { coders, list } = found()
    useProjectStore.setState({ newerFormat: '9.9' } as never)
    window.api = { showMessage: vi.fn() } as never
    const before = useDocumentStore.getState().sources
    expect(applyDecisions(decide(list, [{ kind: 'union' }]), coders, openProjectCoder(), true)).toBeNull()
    expect(useDocumentStore.getState().sources).toBe(before)
  })
})

describe('coders made in memory', () => {
  it('are offered by their providers, without system codes, and compared on their documents only', () => {
    const made: CoderProject = {
      ...theirs(), id: 'whatever', filePath: null, fileName: '', codes: tree(),
      sources: [source('D', 'Entrevista', [sel('v1', ...at('alfa'), 'ANA'), sel('v2', ...at('beta'), 'T')]), source('E', 'Diário', [])],
      sourceContents: { D: text, E: 'Um diário.' }
    }
    const remove = registerVirtualCoders(() => [{ id: 'ia', label: 'IA', description: 'Análise', documents: ['D'], notice: 'Feito por IA', load: () => made }])
    const [offered] = offeredCoders()
    const coder = loadOffered(offered)
    expect(coder).toMatchObject({ id: 'virtual:ia', label: 'IA', filePath: null, documents: ['D'] })
    expect(coder.codes.map((c) => c.guid)).toEqual(['T', 'U'])
    expect(coder.sources[0].selections.map((s) => s.guid)).toEqual(['v2'])

    const { results, list } = found(coder)
    expect(results.docKeys).toHaveLength(1)
    expect(results.skippedDocs.map((s) => s.reason)).toEqual(['outsideScope'])
    expect(summary(list)).toContainEqual(['Tema', [[], ['beta']]])
    remove()
    expect(offeredCoders()).toEqual([])
  })
})

describe('the window', () => {
  it('shows each difference, writes what was decided and asks before losing it', async () => {
    const asked = vi.fn(async () => false)
    window.api = { askConfirm: asked, showMessage: vi.fn() } as never
    const { coders, docs, codes } = found()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const closed = vi.fn()
    await act(async () => { root.render(createElement(ReconcileDialog, { coders, docs, codes, measure: 'characters', threshold: 0.9, onClose: closed })) })

    const rows = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="row"][aria-selected]')]
    const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === label)!
    expect(rows()).toHaveLength(3)
    expect(button('Write to project').disabled).toBe(true)

    await act(async () => { rows()[0].querySelector<HTMLElement>('[role="gridcell"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await act(async () => { rows()[0].querySelector<HTMLElement>('[role="gridcell"]')!.click() })
    const select = document.querySelector<HTMLSelectElement>('[role="dialog"] select')!
    await act(async () => {
      select.value = 'Join the passages (union)'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => { button('Set').click() })
    expect(await confirmDiscardingDecisions()).toBe(false)
    expect(asked).toHaveBeenCalledTimes(1)
    await act(async () => { button('Close').click() })
    expect(closed).not.toHaveBeenCalled()

    await act(async () => { button('Write to project').click() })
    expect(codedWords('T')).toEqual(['alfa', 'gama delta', 'kapa'])
    expect(rows()[0].textContent).toContain('Written')
    expect(await confirmDiscardingDecisions()).toBe(true)

    // Undone behind the window's back: it is to be written again.
    await act(async () => { useUndoStore.getState().undo() })
    expect(rows()[0].textContent).toContain('To be written')
    await act(async () => { root.unmount() })
    host.remove()
  })
})

it('measures listing and writing 5 thousand differences in 100 documents', () => {
  const long = 'palavra '.repeat(400)
  const docs = Array.from({ length: 100 }, (_, i) => `doc${i}`)
  const coded = (extra: number) => docs.map((guid) => source(guid, guid, Array.from({ length: 50 }, (_, i) => sel(`${guid}-${extra}-${i}`, i * 16, i * 16 + 7 + extra, 'T'))))
  const contents = Object.fromEntries(docs.map((g) => [g, long]))
  load(coded(0), tree(), contents)
  const other: CoderProject = { id: 'B', label: 'Bia', fileName: 'b.qdpx', filePath: 'b.qdpx', codes: tree(), sources: coded(8), sourceContents: contents }
  const coders = [openProjectCoder(), other]
  let t = performance.now()
  const list = divergencesFor(coders, matchDocuments(coders), matchCodes(coders), 'characters', 0.9)
  const listed = performance.now() - t
  t = performance.now()
  const result = applyDecisions(list.map((divergence) => ({ divergence, choice: { kind: 'union' } as const, justification: '' })), coders, coders[0], false)!
  const wrote = performance.now() - t
  expect(list).toHaveLength(5000)
  expect(result).toMatchObject({ blocked: 0 })
  expect(useDocumentStore.getState().sources[99].selections).toHaveLength(50)
  console.log(`5000 differences: listed in ${listed.toFixed(0)} ms, written in ${wrote.toFixed(0)} ms`)
})
