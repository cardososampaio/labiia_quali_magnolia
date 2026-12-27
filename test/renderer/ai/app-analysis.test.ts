// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))

import { answerAnalysisTool, isAnalysisTool, specFromApp } from '../../../src/renderer/labiia/ai/app-analysis'
import { useAiState } from '../../../src/renderer/labiia/ai/ai-project-state'
import { stopWatchingRuns } from '../../../src/renderer/labiia/ai/start-run'
import type { AnalysisInitData, TextSource } from '../../../src/renderer/models/types'
import { useAiStore } from '../../../src/renderer/stores/ai-store'
import { useCodeStore } from '../../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { answerAppCall, appName } from '../../../src/renderer/utils/ai/apps'
import { emptyRefs } from '../../../src/renderer/utils/ai/tools'
import specs from '../../../src/renderer/utils/ai/tool-specs.json'

// An analysis asked for in the AI app starts by the same rules as one started
// in the program: only in a saved project the researcher allowed, with names
// replaced unless the app is told otherwise, and one at a time.

const DATA = { sources: [{ guid: 'd1', name: 'A', sourceType: 'text' }, { guid: 'd2', name: 'B', sourceType: 'text' }], codes: [], sourceContents: {} } as unknown as AnalysisInitData
const refs = () => ({ ...emptyRefs(), documents: { D1: 'd1', D2: 'd2', D9: 'apagado' }, codes: { C1: 'a' } })
let ai: Record<string, ReturnType<typeof vi.fn>>
let replies: [string, string, boolean][]

beforeEach(() => {
  replies = []
  ai = {
    runList: vi.fn(async () => []), runStart: vi.fn(async () => undefined), runResume: vi.fn(async () => undefined),
    settingsGet: vi.fn(async () => ({ ollamaUrl: '', hostId: 'h', firstSendSeen: [] })), onRunProgress: vi.fn(() => () => {}),
    step: vi.fn(async () => ({ status: 'step', text: '[E1 …]' }))
  }
  ;(window as unknown as { api: unknown }).api = { platform: 'win32', ai, mcpReply: vi.fn(async (id: string, text: string, err: boolean) => void replies.push([id, text, err])) }
  useProjectStore.setState({ name: 'P', filePath: 'C:/p.qdpx', creatingUserGUID: 'u1', creationDateTime: '2026-01-01T00:00:00Z', isDirty: false })
  useCodeStore.setState({ codes: [{ guid: 'a', name: 'Saúde', isCodable: true, description: 'Falas sobre saúde.', children: [] }] } as never)
  useDocumentStore.setState({ sources: [{ guid: 'd1', name: 'A.txt', sourceType: 'text', selections: [] }] as unknown as TextSource[], sourceContents: { d1: 'O posto de saúde fica longe.\n\nA escola fechou.' }, folders: [], sourceFolder: {} } as never)
  useAiState.setState({ owner: null, ai: null })
  useAiStore.setState({ appsAllowed: true, refs: refs() })
  stopWatchingRuns()
})

describe('the settings an app gives', () => {
  it('uses every document and replaces names unless told otherwise', () => {
    const r = specFromApp({ kind: 'content', question: ' q ' }, refs(), DATA)
    expect(r).toMatchObject({ kind: 'ac', spec: { question: 'q', documents: ['d1', 'd2'], mode: 'ai', anonymize: true, main: { service: 'connected-app' } } })
  })

  it('codes given become the categories, and the depth and context reach the thematic analysis', () => {
    expect(specFromApp({ kind: 'content', question: 'q', codes: ['c1'], documents: ['D2'], anonymize: false }, refs(), DATA)).toMatchObject({ spec: { mode: 'project', categoryCodes: ['a'], documents: ['d2'], anonymize: false } })
    expect(specFromApp({ kind: 'thematic', question: 'q', depth: 'deep', context: 'c' }, refs(), DATA)).toMatchObject({ kind: 'atr', spec: { depth: 'aprofundada', context: 'c' } })
    expect(specFromApp({ kind: 'thematic', question: 'q' }, refs(), DATA)).toMatchObject({ spec: { depth: 'essencial' } })
    expect(specFromApp({ kind: 'thematic', question: 'q', depth: 'quick' }, refs(), DATA)).toMatchObject({ kind: 'atr', spec: { depth: 'rapida' } })
  })

  it('a grounded theory and a discourse analysis take their own choices, each with a default', () => {
    expect(specFromApp({ kind: 'grounded', question: 'q' }, refs(), DATA)).toMatchObject({ kind: 'tf', spec: { vertente: 'construtivista', depth: 'essencial', documents: ['d1', 'd2'], anonymize: true } })
    expect(specFromApp({ kind: 'grounded', question: 'q', strand: 'straussian', depth: 'deep', watch_concepts: ' resiliência ', context: 'c' }, refs(), DATA)).toMatchObject({ kind: 'tf', spec: { vertente: 'straussiana', depth: 'aprofundada', vigilancia: 'resiliência', context: 'c' } })
    expect(specFromApp({ kind: 'grounded', question: 'q', strand: 'classic' }, refs(), DATA)).toMatchObject({ spec: { vertente: 'classica' } })
    expect(specFromApp({ kind: 'discourse', question: 'q' }, refs(), DATA)).toMatchObject({ kind: 'ad', spec: { leitura: 'panoramica' } })
    expect(specFromApp({ kind: 'discourse', question: 'q', reading: 'intensive', criterion: 'participação' }, refs(), DATA)).toMatchObject({ kind: 'ad', spec: { leitura: 'intensiva', criterio: 'participação' } })
  })

  it('understands every kind and choice the connector offers', () => {
    const props = (specs as unknown as { name: string; schema: { properties: Record<string, { enum?: string[] }> } }[]).find((s) => s.name === 'start_analysis')!.schema.properties
    const kinds = props.kind.enum!.map((kind) => specFromApp({ kind, question: 'q' }, refs(), DATA))
    expect(kinds.map((k) => 'kind' in k && k.kind)).toEqual(['ac', 'atr', 'tf', 'ad'])
    const strands = props.strand.enum!.map((strand) => specFromApp({ kind: 'grounded', question: 'q', strand }, refs(), DATA) as { spec: { vertente: string } })
    expect(new Set(strands.map((s) => s.spec.vertente)).size).toBe(3)
  })

  it('refuses what it cannot understand instead of guessing', () => {
    for (const input of [{ kind: 'content' }, { kind: 'other', question: 'q' }, { kind: 'content', question: 'q', documents: ['D7'] }, { kind: 'content', question: 'q', documents: ['D9'] }, { kind: 'content', question: 'q', codes: ['C7'] }]) {
      expect(specFromApp(input, refs(), DATA)).toHaveProperty('error')
    }
  })
})

describe('the analysis tools', () => {
  const call = (name: string, input: Record<string, unknown> = {}) => answerAnalysisTool({ session: 's', name, input }, 'Claude Desktop')

  it('are the ones the connector offers', () => {
    const names = (specs as { name: string }[]).map((s) => s.name)
    for (const n of ['start_analysis', 'next_step', 'read_step', 'submit_step']) {
      expect(isAnalysisTool(n)).toBe(true)
      expect(names).toContain(n)
    }
    expect(isAnalysisTool('list_documents')).toBe(false)
  })

  it('starts the analysis as the settings screen does', async () => {
    const r = await call('start_analysis', { kind: 'content', question: 'q', documents: ['D1'], codes: ['C1'] })
    expect(r).toMatchObject({ isError: false })
    expect(ai.runStart).toHaveBeenCalledOnce()
    expect(JSON.stringify(ai.runStart!.mock.calls[0])).toContain('connected-app')
  })

  it('one analysis at a time in the app, beside one that another service does', async () => {
    const input = { kind: 'content', question: 'q', documents: ['D1'], codes: ['C1'] }
    await call('start_analysis', input)
    ai.runList!.mockResolvedValue([{ id: 'r', status: 'running', service: 'connected-app' }])
    expect(await call('start_analysis', input)).toMatchObject({ isError: true })
    expect(ai.runStart).toHaveBeenCalledOnce()
    ai.runList!.mockResolvedValue([{ id: 'r', status: 'running', service: 'openai' }])
    expect(await call('start_analysis', input)).toMatchObject({ isError: false })
    expect(ai.runStart).toHaveBeenCalledTimes(2)
  })

  it('goes on with an analysis left in the middle when the app asks for a step', async () => {
    await call('start_analysis', { kind: 'content', question: 'q', documents: ['D1'], codes: ['C1'] })
    ai.step!.mockResolvedValueOnce({ status: 'none', text: 'No analysis' })
    ai.runList!.mockResolvedValue([{ id: 'velha', service: 'openai', status: 'interrupted' }, { id: 'minha', service: 'connected-app', status: 'interrupted' }])
    expect((await call('next_step')).text).toBe('[E1 …]')
    expect(ai.runResume).toHaveBeenCalledWith('minha')
  })

  it('a failure is said without its words, which may quote the material', async () => {
    ai.step!.mockRejectedValue(new Error('trecho da entrevista'))
    const r = await call('submit_step', { step: 'E1', answer: 'x' })
    expect(r.isError).toBe(true)
    expect(r.text).not.toContain('entrevista')
  })

  it('nothing is started or handed over before the researcher allows the project', async () => {
    useAiStore.setState({ appsAllowed: false })
    for (const name of ['start_analysis', 'next_step']) answerAppCall({ callId: name, session: 's', client: 'claude-ai', name, input: { kind: 'content', question: 'q' } })
    await vi.waitFor(() => expect(replies).toHaveLength(2))
    expect(replies.every(([, text, err]) => err && /hasn't yet let/.test(text))).toBe(true)
    expect(ai.runStart).not.toHaveBeenCalled()
    expect(ai.step).not.toHaveBeenCalled()
  })

  it('names the apps as people know them', () => {
    expect(['claude-ai', 'claude-code', 'antigravity-client'].map(appName)).toEqual(['Claude Desktop', 'Claude Code', 'Antigravity'])
  })
})
