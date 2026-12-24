// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))

import type { Code, PlainTextSelection, TextSource } from '../../../src/renderer/models/types'
import { openProjectCoder } from '../../../src/renderer/components/Analysis/intercoder/load-coders'
import { computeAgreement, matchCodes, matchDocuments, percentAgreement } from '../../../src/renderer/components/Analysis/intercoder/intercoder-model'
import { alignCoders, loadOffered, offeredCoders, registerVirtualCoders, type OfferedCoder } from '../../../src/renderer/labiia/agreement/virtual-coders'
import { aiCoders } from '../../../src/renderer/labiia/ai/virtual-coder'
import { projectKey, useAiState, type AnalysisIndex } from '../../../src/renderer/labiia/ai/ai-project-state'
import { unitHash } from '../../../src/renderer/labiia/ai/ac-units'
import { useCodeStore } from '../../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'

// A content analysis is compared with people unit by unit, as the AI answered.

const PARAGRAPHS = ['A escola fica longe de casa.', 'O ônibus demora muito.', 'Gosto da praça.', 'Falta médico no posto.']
const TEXT = PARAGRAPHS.join('\n')
const places = PARAGRAPHS.map((p) => ({ start: TEXT.indexOf(p), end: TEXT.indexOf(p) + p.length, text: p }))

const sel = (start: number, end: number, codeGuid: string): PlainTextSelection =>
  ({ guid: `s${start}${codeGuid}`, name: '', startPosition: start, endPosition: end, codings: [{ guid: `c${start}${codeGuid}`, codeGuid }] }) as PlainTextSelection

const rows = (list: unknown[]): string => list.map((r) => JSON.stringify(r)).join('\n') + '\n'
let files: Record<string, string> = {}
const analysisReadAll = vi.fn(async (_id: string, path: string) => {
  if (files[path] === undefined) throw new Error('not-found')
  return files[path]
})

function analysis(id: string, more: Partial<AnalysisIndex> = {}): AnalysisIndex {
  return { id, kind: 'ac', createdAt: '2026-01-02T10:00:00Z', service: 'openai', model: 'modelo', question: 'Do que reclamam?', status: 'done', anonymize: false, proposalsDelivered: true, ...more }
}
const settle = () => new Promise((ok) => setTimeout(ok, 0))
let project = 0

async function offered(): Promise<OfferedCoder[]> {
  offeredCoders()
  await settle()
  return offeredCoders()
}

registerVirtualCoders(aiCoders)

beforeEach(() => {
  analysisReadAll.mockClear()
  ;(window as unknown as { api: unknown }).api = { ai: { analysisReadAll } }
  // A project of its own for each test: the files of an analysis are read once.
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: `C:/p${++project}.qdpx` })
  useCodeStore.getState().setCodes(['ESC', 'BUS'].map((guid) => ({ guid, name: guid, isCodable: true, children: [] }) as unknown as Code))
  useDocumentStore.setState({
    // The person coded a few words of the first and of the second paragraph.
    sources: [{ guid: 'D1', name: 'Relato', sourceType: 'text', selections: [sel(2, 8, 'ESC'), sel(places[1].start + 2, places[1].start + 8, 'BUS')] }] as unknown as TextSource[],
    sourceContents: { D1: TEXT }, folders: [], sourceFolder: {}
  } as never)
  useAiState.setState({ owner: projectKey(useProjectStore.getState()), ai: { projectId: 'x', analyses: [analysis('a1')] } })
  files = {
    'labiia-manifesto.json': JSON.stringify({ mode: 'project', anonymize: false }),
    'programa/livro-de-categorias.json': JSON.stringify([
      { ref: 'K1', codeGuid: 'ESC', name: 'ESC', examplesPos: [], examplesNeg: [] },
      { ref: 'K2', codeGuid: 'BUS', name: 'BUS', examplesPos: [], examplesNeg: [] }
    ]),
    'programa/unidades.jsonl': rows(places.map((p, i) => ({ unitId: `U${i + 1}`, sourceGuid: 'D1', start: p.start, end: p.end, hash: unitHash(p.text) }))),
    'classificacoes.jsonl': rows([
      { unitId: 'U1', status: 'ok', categories: ['K1'] },
      { unitId: 'U2', status: 'ok', categories: ['K2'] },
      { unitId: 'U3', status: 'sem_categoria', categories: [] },
      { unitId: 'U4', status: 'sem_maioria', categories: [] }
    ])
  }
})

describe('the AI as a coder', () => {
  it('codes the units it answered about, one with no category among them', async () => {
    const [coder] = await offered()
    expect(coder.label).toContain('Do que reclamam?')
    expect(coder.units).toHaveLength(3)
    expect(coder.documents).toEqual(['D1'])
    const project = loadOffered(coder)
    expect(project.sources[0].selections.map((s) => [s.startPosition, s.codings.map((c) => c.codeGuid)])).toEqual([
      [places[0].start, ['ESC']], [places[1].start, ['BUS']]
    ])
    expect(coder.notice).toContain('1')
  })

  it('agrees with a person who marked a passage inside each unit', async () => {
    const list = await offered()
    const coders = alignCoders([openProjectCoder(), loadOffered(list[0])], list)
    expect(coders[0].sources[0].selections.map((s) => [s.startPosition, s.endPosition])).toEqual([
      [places[0].start, places[0].end], [places[1].start, places[1].end]
    ])
    const results = computeAgreement({ projects: coders, docs: matchDocuments(coders), codes: matchCodes(coders), extents: { D1: { text: { '': TEXT.length } } }, threshold: 0.5 })
    for (const code of ['ESC', 'BUS']) expect(percentAgreement(results.cells[code].D1.chars[0]!)).toBe(1)
    // The passages as marked would not agree.
    const asMarked = [openProjectCoder(), loadOffered(list[0])]
    const raw = computeAgreement({ projects: asMarked, docs: matchDocuments(asMarked), codes: matchCodes(asMarked), extents: { D1: { text: { '': TEXT.length } } }, threshold: 0.5 })
    expect(percentAgreement(raw.cells.ESC.D1.chars[0]!)).toBeLessThan(1)
    expect(coders[1].sources[0].selections).toEqual(loadOffered(list[0]).sources[0].selections)
  })

  it('leaves people as they are when no coder judges by unit', () => {
    const people = [openProjectCoder()]
    expect(alignCoders(people, [])).toBe(people)
  })

  it('leaves out, and counts, a unit whose text changed', async () => {
    useDocumentStore.setState({ sourceContents: { D1: TEXT.replace('ônibus', 'metrô!') } } as never)
    const [coder] = await offered()
    expect(coder.units?.map((u) => u.start)).toEqual([places[0].start, places[2].start])
  })

  it('warns when the AI had examples or read hidden text', async () => {
    const plain = (await offered())[0].notice!
    useAiState.setState({ ai: { projectId: 'x', analyses: [analysis('a2', { mask: 'abc' })] } })
    files['programa/exemplos.json'] = '[]'
    const warned = (await offered())[0].notice!
    expect(warned.length).toBeGreaterThan(plain.length)
  })

  it('offers no analysis with categories of its own, unfinished or missing', async () => {
    files['labiia-manifesto.json'] = JSON.stringify({ mode: 'ai' })
    expect(await offered()).toEqual([])
    useAiState.setState({ ai: { projectId: 'x', analyses: [analysis('a3', { status: 'running' }), analysis('a4', { kind: 'atr' })] } })
    expect(await offered()).toEqual([])
    files = {}
    useAiState.setState({ ai: { projectId: 'x', analyses: [analysis('a5')] } })
    expect(await offered()).toEqual([])
  })
})
