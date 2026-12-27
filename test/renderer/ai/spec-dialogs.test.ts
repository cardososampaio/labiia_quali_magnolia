// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { i18n, t } from '../../../src/renderer/i18n'
import type { AnalysisInitData } from '../../../src/renderer/models/types'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { useAiStore } from '../../../src/renderer/stores/ai-store'
import { usePreferencesStore } from '../../../src/renderer/stores/preferences-store'
import { useCodeStore } from '../../../src/renderer/stores/code-store'
import { useAiConnectionsStore } from '../../../src/renderer/labiia/ai/ai-connections-store'
import { projectKey, useAiState } from '../../../src/renderer/labiia/ai/ai-project-state'
import type { AiSettings, KeyStatus, RunProgress } from '../../../src/renderer/labiia/ai/ai-bridge'
import type { AcSpec } from '../../../src/renderer/labiia/ai/ac-run'
import type { AtrSpec } from '../../../src/renderer/labiia/ai/atr-corpus'
import { estimateAtr } from '../../../src/renderer/labiia/ai/atr-run'
import { paragraphUnits } from '../../../src/renderer/labiia/ai/ac-units'
import {
  StartRunError,
  acExtraCalls,
  alongside,
  startErrorText,
  startRun,
  stopWatchingRuns,
  useAiResultsRequest
} from '../../../src/renderer/labiia/ai/start-run'
import { AtrSpecDialog } from '../../../src/renderer/components/AI/Auto/AtrSpecDialog'
import { AdSpecDialog } from '../../../src/renderer/components/AI/Auto/AdSpecDialog'
import { TfSpecDialog } from '../../../src/renderer/components/AI/Auto/TfSpecDialog'
import type { AdSpec, TfSpec } from '../../../src/renderer/labiia/ai/atr-corpus'
import { AcSpecDialog } from '../../../src/renderer/components/AI/Auto/AcSpecDialog'
import { RunWarningDialog } from '../../../src/renderer/components/AI/Auto/RunWarningDialog'

// The settings screens of the automatic AI analyses say why Run is disabled,
// warn about time and cost before running, tell the researcher once per
// service that the corpus will be sent there, and start the analysis with
// the project's id, so its results only ever go back to this project.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let keys: KeyStatus[]
let settings: AiSettings
let progress: ((p: RunProgress) => void) | null
/** The AI apps found on the computer. */
let apps = { 'claude-code': false, antigravity: false }
let ai: ReturnType<typeof makeAi>

function makeAi() {
  return {
    appFound: vi.fn(async () => apps),
    keyStatus: vi.fn(async () => keys),
    chatgptStatus: vi.fn(async () => null),
    settingsGet: vi.fn(async () => settings),
    settingsSet: vi.fn(async (patch: Partial<AiSettings>) => (settings = { ...settings, ...patch })),
    listModels: vi.fn(async () => [{ id: 'gpt-small', label: 'GPT small', contextTokens: 100000 }]),
    runList: vi.fn(async () => []),
    runStart: vi.fn(async () => undefined),
    complete: vi.fn(async () => 'Falas sobre o trabalho na escola.'),
    onRunProgress: vi.fn((cb: (p: RunProgress) => void) => {
      progress = cb
      return () => { progress = null }
    })
  }
}

const SAUDE = 'Eu sempre falo sobre saúde e o posto que fica longe de casa.'
const ESCOLA = 'A escola da minha filha fechou e agora ela estuda longe.'
const TEXT = `${SAUDE}\n\n${ESCOLA}\n`

function cp(text: string, part: string): [number, number] {
  const start = [...text.slice(0, text.indexOf(part))].length
  return [start, start + [...part].length]
}

function sel(guid: string, [start, end]: [number, number], codeGuid: string) {
  return { guid, startPosition: start, endPosition: end, codings: [{ guid: `c-${guid}`, codeGuid }] }
}

function projectData(over: Partial<AnalysisInitData> = {}): AnalysisInitData {
  return {
    toolType: 'word-frequencies',
    theme: 'light',
    sources: [{ guid: 'd1', name: 'Entrevista 1.txt', sourceType: 'text' }],
    folders: [],
    codes: [
      { guid: 'a', name: 'Saúde', isCodable: true, description: 'Falas sobre saúde.' },
      { guid: 'b', name: 'Escola', isCodable: true }
    ],
    tags: [],
    categories: [],
    sourceContents: { d1: TEXT },
    sourceSelections: { d1: [sel('s1', cp(TEXT, SAUDE), 'a'), sel('s2', cp(TEXT, ESCOLA), 'b')] },
    tagMembers: {},
    sourceFolder: {},
    ...over
  } as AnalysisInitData
}

let root: Root
let host: HTMLDivElement

const flush = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)) })

async function render(element: ReturnType<typeof createElement>) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(element) })
  await flush()
}

async function unmount() {
  await act(async () => { root?.unmount() })
  host?.remove()
}

const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined
const runButton = () => button(t('labiia.ai.spec.run'))!
const text = () => document.body.textContent ?? ''

async function click(b: HTMLElement) {
  act(() => { b.click() })
  await flush()
}

function type(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Run, then Run again in the warning. */
async function runThroughWarning() {
  await click(runButton())
  expect(text()).toContain(t('labiia.ai.runWarning.title'))
  const warning = document.querySelector('.labiia-ai-run-warning')!
  await click([...warning.querySelectorAll('button')].find((b) => b.textContent === t('labiia.ai.runWarning.run'))!)
}

beforeEach(() => {
  keys = [{ service: 'openai', saved: true } as KeyStatus]
  settings = { ollamaUrl: '', hostId: 'h', firstSendSeen: ['openai'], chatgptWelcomeSeen: true }
  progress = null
  ai = makeAi()
  ;(window as unknown as { api: unknown }).api = { platform: 'win32', ai }
  useAiConnectionsStore.setState({ services: useAiConnectionsStore.getState().services.map((s) => ({ ...s, connected: false })) })
  useProjectStore.setState({ filePath: 'C:/pesquisa/projeto.qdpx', creatingUserGUID: 'u1', creationDateTime: '2026-01-01T00:00:00Z', isDirty: false })
  useCodeStore.setState({
    codes: [
      { guid: 'a', name: 'Saúde', isCodable: true, description: 'Falas sobre saúde.', children: [] },
      { guid: 'b', name: 'Escola', isCodable: true, children: [] }
    ]
  })
  useAiState.setState({ owner: null, ai: null })
  useAiResultsRequest.setState({ runId: null, seq: 0 })
  stopWatchingRuns()
})

afterEach(async () => {
  await unmount()
  void i18n.changeLanguage('en')
})

const atrInitial: Partial<AtrSpec> = { question: 'Como as famílias falam do acesso a serviços?' }
const acInitial: Partial<AcSpec> = { question: 'Que serviços aparecem nas falas?', mode: 'project', categoryCodes: ['a', 'b'] }

describe('AI analysis settings: Run and its reasons', () => {
  it('run is disabled without a connected service and says why', async () => {
    keys = []
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: atrInitial }))
    expect(runButton().disabled).toBe(true)
    expect(text()).toContain(t('labiia.ai.spec.blocked.noService'))
    expect(button(t('labiia.ai.spec.openConnections'))).toBeDefined()
  })

  it('a second analysis may run beside another, and a third may not', async () => {
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: atrInitial }))
    act(() => progress!({ id: 'outra', status: 'running', calls: 1, files: 0 }))
    await flush()
    expect(runButton().disabled).toBe(false)
    act(() => progress!({ id: 'mais-uma', status: 'running', calls: 1, files: 0 }))
    await flush()
    expect(runButton().disabled).toBe(true)
    expect(text()).toContain(t('labiia.ai.tooManyRuns'))
    act(() => progress!({ id: 'outra', status: 'done', calls: 9, files: 3 }))
    await flush()
    expect(runButton().disabled).toBe(false)
  })

  it('says that two analyses on the same service share its limit, and lets both run', async () => {
    const shared = () => host.querySelector('[data-testid="ai-shared-service"]')?.textContent
    act(() => useAiState.setState({ owner: projectKey(useProjectStore.getState()), ai: { projectId: 'p1', analyses: [] } }))
    const other = { id: 'outra', kind: 'tf', status: 'running', createdAt: null, model: 'm', question: null, calls: 1, files: 0 }
    const open = () => render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: atrInitial }))
    ai.runList.mockResolvedValue([{ ...other, service: 'gemini' }] as never)
    await open()
    expect(shared()).toBeUndefined()
    act(() => root.unmount())
    // The evaluators' service counts too.
    ai.runList.mockResolvedValue([{ ...other, service: 'gemini', secondaryService: 'openai' }] as never)
    await open()
    expect(shared()).toBe(t('labiia.ai.spec.sharesPlan', { service: 'OpenAI' }))
    expect(runButton().disabled).toBe(false)
  })

  it('the app the researcher works in takes one analysis at a time', () => {
    const app = { service: 'connected-app', model: 'connected-app', effort: 'high' } as const
    expect(alongside({ a: ['connected-app'] }, app)).toEqual({ tooMany: false, appBusy: true, shared: null })
    expect(alongside({ a: ['connected-app'] }, { service: 'openai', model: 'm', effort: 'high' })).toEqual({ tooMany: false, appBusy: false, shared: null })
  })

  it('unsaved project must be saved first', async () => {
    useProjectStore.setState({ filePath: null })
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: atrInitial }))
    expect(runButton().disabled).toBe(true)
    expect(text()).toContain(t('labiia.ai.spec.blocked.unsaved'))
  })

  it('run is disabled without a question or with an empty corpus', async () => {
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData({ sourceContents: { d1: '  ' } }), onStart: vi.fn() }))
    expect(runButton().disabled).toBe(true)
    expect(text()).toContain(t('labiia.ai.spec.blocked.noQuestion'))
    expect(text()).toContain(t('labiia.ai.spec.blocked.emptyCorpus'))
  })
})

describe('AI analysis settings: AI apps as the service', () => {
  const services = () => [...document.querySelectorAll<HTMLOptionElement>('select option')].map((o) => o.value)
  afterEach(() => {
    apps = { 'claude-code': false, antigravity: false }
    usePreferencesStore.setState({ aiAppsEnabled: false })
  })

  it('offers the apps found on the computer, and the connected one while AI apps are allowed', async () => {
    apps = { 'claude-code': true, antigravity: false }
    usePreferencesStore.setState({ aiAppsEnabled: true })
    await render(createElement(AcSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: acInitial }))
    expect(services()).toEqual(expect.arrayContaining(['openai', 'claude-code', 'connected-app']))
    expect(services()).not.toContain('antigravity')
  })

  it('a connected app needs the project allowed, and its model is not asked here', async () => {
    usePreferencesStore.setState({ aiAppsEnabled: true })
    useAiStore.setState({ appsAllowed: false })
    await render(createElement(AcSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: acInitial }))
    const service = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'connected-app'))!
    act(() => {
      service.value = 'connected-app'
      service.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flush()
    expect(runButton().disabled).toBe(true)
    expect(text()).toContain(t('labiia.ai.spec.blocked.appNotAllowed'))
    expect(text()).toContain(t('labiia.ai.apps.note.connected-app'))
    expect(text()).not.toContain(t('labiia.ai.model.effort'))
    // A draft is one answer on its own, which an app does not give.
    expect(button(t('labiia.ai.spec.draft'))).toBeUndefined()
    act(() => useAiStore.setState({ appsAllowed: true }))
    expect(runButton().disabled).toBe(false)
  })
})

describe('AI analysis settings: content analysis codebook', () => {
  it('codes without description are listed and leave the run unless a draft is approved', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AcSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: acInitial }))
    const missing = document.querySelector('[data-testid="missing-definitions"]')!
    expect(missing.textContent).toContain('Escola')
    expect(missing.textContent).not.toContain('Saúde')
    await runThroughWarning()
    expect(onStart).toHaveBeenCalledOnce()
    const spec = (onStart.mock.calls[0] as unknown as ['ac', AcSpec])[1]
    expect(spec.categoryCodes).toEqual(['a'])
  })

  it('a refused draft keeps the code out of the run', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AcSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: acInitial }))
    await click(button(t('labiia.ai.spec.draft'))!)
    await click(button(t('labiia.ai.spec.reject'))!)
    expect(text()).toContain(t('labiia.ai.spec.rejected'))
    expect(useCodeStore.getState().findCode('b')?.description).toBeUndefined()
    await runThroughWarning()
    expect((onStart.mock.calls[0] as unknown as ['ac', AcSpec])[1].categoryCodes).toEqual(['a'])
  })

  it('a refused draft can be drafted again', async () => {
    await render(createElement(AcSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: acInitial }))
    await click(button(t('labiia.ai.spec.draft'))!)
    await click(button(t('labiia.ai.spec.reject'))!)
    expect(button(t('labiia.ai.spec.draft'))!.disabled).toBe(false)
    await click(button(t('labiia.ai.spec.draft'))!)
    expect(ai.complete).toHaveBeenCalledTimes(2)
    expect(document.querySelector('.labiia-ai-draft textarea')).not.toBeNull()
  })

  it('approved draft is written to the code description', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AcSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: acInitial }))
    await click(button(t('labiia.ai.spec.draft'))!)
    // One call per code without a description, with its name and passages.
    expect(ai.complete).toHaveBeenCalledOnce()
    const [model, , message] = ai.complete.mock.calls[0] as unknown as [{ service: string; model: string }, string, string]
    expect(model).toMatchObject({ service: 'openai', model: 'gpt-small' })
    expect(message).toContain('Escola')
    expect(message).toContain(ESCOLA)
    expect(message).not.toContain(SAUDE)
    // The researcher edits the draft before approving it.
    const draft = document.querySelector<HTMLTextAreaElement>('.labiia-ai-draft textarea')!
    expect(draft.value).toBe('Falas sobre o trabalho na escola.')
    type(draft, 'Falas sobre a escola dos filhos.')
    await click(button(t('labiia.ai.spec.approve'))!)
    expect(useCodeStore.getState().findCode('b')?.description).toBe('Falas sobre a escola dos filhos.')
    expect(useProjectStore.getState().isDirty).toBe(true)
    expect(document.querySelector('[data-testid="missing-definitions"]')).toBeNull()
    await runThroughWarning()
    expect((onStart.mock.calls[0] as unknown as ['ac', AcSpec])[1].categoryCodes).toEqual(['a', 'b'])
  })
})

describe('AI analysis settings: warning and first send', () => {
  it('warning shows the estimate and recommends a smaller model with xhigh effort', async () => {
    await render(createElement(RunWarningDialog, { words: 1234, calls: 42, service: 'openai', model: 'gpt-small', onRun: () => {}, onBack: () => {} }))
    expect(text()).toContain(t('labiia.ai.runWarning.long'))
    expect(text()).toContain(t('labiia.ai.runWarning.recommend'))
    expect(t('labiia.ai.runWarning.recommend')).toMatch(/extra high/)
    expect(text()).toContain(t('labiia.ai.runWarning.words', { count: 1234 }))
    expect(text()).toContain(t('labiia.ai.runWarning.calls', { count: 42 }))
    expect(text()).toContain(t('labiia.ai.runWarning.service', { name: 'OpenAI' }))
    expect(text()).toContain(t('labiia.ai.runWarning.model', { name: 'gpt-small' }))
    expect(button(t('labiia.ai.runWarning.run'))).toBeDefined()
    expect(button(t('labiia.ai.runWarning.back'))).toBeDefined()
    await unmount()
    // A thematic analysis starts at high effort, the effort its warning
    // recommends for a first run.
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: atrInitial }))
    const effort = document.querySelector<HTMLSelectElement>(`select[aria-label="${t('labiia.ai.model.effort')}"]`)!
    expect(effort.value).toBe('high')
  })

  it('a thematic analysis shows its calls and its time as a range that depends on the service', async () => {
    await render(
      createElement(RunWarningDialog, {
        words: 900,
        calls: 55,
        callsMax: 99,
        minutes: { min: 9, max: 17 },
        service: 'openai',
        model: 'm',
        guided: true,
        onRun: () => {},
        onBack: () => {}
      })
    )
    expect(text()).toContain(t('labiia.ai.runWarning.callsRange', { min: 55, max: 99 }))
    // A first thematic run at high effort gives a result in reasonable time;
    // extra high can take several times longer.
    expect(text()).toContain(t('labiia.ai.runWarning.recommendAtr'))
    expect(text()).not.toContain(t('labiia.ai.runWarning.recommend'))
    expect(t('labiia.ai.runWarning.recommendAtr')).toMatch(/High/)
    expect(text()).toContain(t('labiia.ai.runWarning.timeRange', { min: 9, max: 17 }))
    const items = [...document.querySelectorAll('li')].map((li) => li.textContent)
    expect(items).not.toContain(t('labiia.ai.runWarning.calls', { count: 55 }))
    await unmount()
  })

  it('ac warning shows the paragraph count above 2000', async () => {
    const extra = { pilot: 2, induction: true, anonymize: 3 }
    await render(createElement(RunWarningDialog, { words: 90000, calls: 375, service: 'openai', model: 'm', ac: { paragraphs: 2500, proposals: 2500, extra }, onRun: () => {}, onBack: () => {} }))
    expect(text()).toContain(t('labiia.ai.runWarning.paragraphs', { count: 2500 }))
    expect(text()).toContain(t('labiia.ai.runWarning.manyProposals', { count: 2500 }))
    // The calls beyond classification are declared, never hidden.
    expect(text()).toContain(t('labiia.ai.runWarning.extraInduce'))
    expect(text()).toContain(t('labiia.ai.runWarning.extraPilot', { count: 2 }))
    expect(text()).toContain(t('labiia.ai.runWarning.extraAnonymize', { count: 3 }))
    await unmount()
    await render(createElement(RunWarningDialog, { words: 900, calls: 9, service: 'openai', model: 'm', ac: { paragraphs: 1500, proposals: 1500, extra: { pilot: 0, induction: false, anonymize: 0 } }, onRun: () => {}, onBack: () => {} }))
    expect(text()).toContain(t('labiia.ai.runWarning.paragraphs', { count: 1500 }))
    expect(text()).not.toContain(t('labiia.ai.runWarning.manyProposals', { count: 1500 }))
  })

  it('the extra calls of a content analysis follow its mode and anonymisation', () => {
    const units = paragraphUnits(projectData(), 'documents', ['d1'], [], true).units
    const main = { service: 'openai' as const, model: 'm', effort: 'xhigh' as const }
    expect(acExtraCalls({ mode: 'project', anonymize: false, main }, units)).toEqual({ pilot: 0, induction: false, anonymize: 0 })
    expect(acExtraCalls({ mode: 'ai', anonymize: true, main }, units)).toEqual({ pilot: 1, induction: true, anonymize: 1 })
    const many = Array.from({ length: 100 }, (_, i) => ({ ...units[0], unitId: `U${i + 1}` }))
    // The pilot takes up to 30 units, in batches of 20.
    expect(acExtraCalls({ mode: 'ai', anonymize: false, main }, many).pilot).toBe(2)
  })

  it('first send notice appears once per service', async () => {
    settings.firstSendSeen = []
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: atrInitial }))
    await runThroughWarning()
    expect(text()).toContain(t('labiia.ai.firstSend.text', { service: 'OpenAI' }))
    expect(onStart).not.toHaveBeenCalled()
    await click(button(t('labiia.ai.firstSend.continue'))!)
    expect(ai.settingsSet).toHaveBeenCalledWith({ firstSendSeen: ['openai'] })
    expect(onStart).toHaveBeenCalledOnce()
    await unmount()
    // The second time, straight from the warning to the start.
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: atrInitial }))
    await runThroughWarning()
    expect(text()).not.toContain(t('labiia.ai.firstSend.text', { service: 'OpenAI' }))
    expect(onStart).toHaveBeenCalledTimes(2)
  })

  it('anonymize checkbox reaches the run spec and its caption changes', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: atrInitial }))
    const caption = () => document.querySelector('.labiia-ai-anonymize-caption')!.textContent
    expect(caption()).toBe(t('labiia.ai.spec.anonymizeOff'))
    await click(document.querySelector<HTMLInputElement>('.labiia-ai-anonymize input')!)
    expect(caption()).toBe(t('labiia.ai.spec.anonymizeOn'))
    await runThroughWarning()
    const spec = (onStart.mock.calls[0] as unknown as ['atr', AtrSpec])[1]
    expect(spec.anonymize).toBe(true)
    expect(spec.main).toMatchObject({ service: 'openai', model: 'gpt-small', effort: 'high' })
  })

  it('anonymize captions say what each state means', () => {
    void i18n.changeLanguage('pt-BR')
    expect(t('labiia.ai.spec.anonymizeOn')).toContain('o texto original ainda é enviado ao serviço para a IA achar os nomes')
    expect(t('labiia.ai.spec.anonymizeOff')).toContain('os nomes do corpus já são pseudônimos ou que tenho autorização para mantê-los')
  })

  it('pdfs analysed as a single unit are named before running', async () => {
    const data = projectData({
      sources: [
        { guid: 'd1', name: 'Entrevista 1.txt', sourceType: 'text' },
        { guid: 'p1', name: 'Relatório da escola.pdf', sourceType: 'pdf' }
      ],
      sourceContents: { d1: TEXT, p1: 'Linha um do relatório\nlinha dois do relatório\nlinha três' },
      sourceSelections: {}
    })
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AcSpecDialog, { onClose: () => {}, data, onStart, initial: { ...acInitial, mode: 'ai' } }))
    expect(document.querySelector('[data-testid="whole-pdfs"]')!.textContent).toContain('Relatório da escola.pdf')
    await click(runButton())
    expect(document.querySelector('.labiia-ai-run-warning')!.textContent).toContain('Relatório da escola.pdf')
  })
})

describe('AI analysis settings: the other model and closing', () => {
  it('a new analysis starts with the model of the evaluators on, as the main one at high effort', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: atrInitial }))
    expect(text()).toContain(t('labiia.ai.spec.secondaryHelp'))
    expect(document.querySelector<HTMLInputElement>('.labiia-ai-spec-section .lex-field-check input')!.checked).toBe(true)
    expect(runButton().disabled).toBe(false)
    await runThroughWarning()
    const sent = (onStart.mock.calls[0] as unknown as ['atr', AtrSpec])[1]
    expect(sent.secondary).toMatchObject({ service: sent.main.service, model: sent.main.model, effort: 'high' })
  })

  it('the model of the evaluators left empty blocks run with a reason, and a typed one is sent', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: atrInitial }))
    // Opened again with the list of models unavailable, the model is typed.
    const check = document.querySelector<HTMLInputElement>('.labiia-ai-spec-section .lex-field-check input')!
    await click(check)
    ai.listModels.mockRejectedValueOnce(new Error('offline'))
    await click(check)
    const typed = document.querySelector<HTMLInputElement>(`input[aria-label="${t('labiia.ai.spec.secondaryTitle')}: ${t('labiia.ai.model.model')}"]`)!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const type = async (value: string): Promise<void> => {
      act(() => {
        setter.call(typed, value)
        typed.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await flush()
    }
    await type('')
    expect(runButton().disabled).toBe(true)
    expect(text()).toContain(t('labiia.ai.spec.blocked.noSecondary'))
    await type('modelo-critico')
    expect(runButton().disabled).toBe(false)
    await runThroughWarning()
    expect((onStart.mock.calls[0] as unknown as ['atr', AtrSpec])[1].secondary).toMatchObject({ service: 'openai', model: 'modelo-critico' })
  })

  it('with the model of the evaluators switched off, no other model is sent', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: atrInitial }))
    await click(document.querySelector<HTMLInputElement>('.labiia-ai-spec-section .lex-field-check input')!)
    expect(document.querySelector<HTMLInputElement>('.labiia-ai-spec-section .lex-field-check input')!.checked).toBe(false)
    await runThroughWarning()
    expect((onStart.mock.calls[0] as unknown as ['atr', AtrSpec])[1].secondary).toBeUndefined()
  })

  it('quick depth explains itself, hides the independent evaluators and sends none', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: atrInitial }))
    expect(text()).toContain(t('labiia.ai.spec.secondaryUse'))
    await click(button(t('labiia.ai.spec.depthQuick'))!)
    expect(text()).toContain(t('labiia.ai.spec.depthQuickHelp'))
    expect(text()).not.toContain(t('labiia.ai.spec.secondaryUse'))
    await runThroughWarning()
    const sent = (onStart.mock.calls[0] as unknown as ['atr', AtrSpec])[1]
    expect(sent.depth).toBe('rapida')
    expect(sent.secondary).toBeUndefined()
  })

  it('a grounded theory explains the chosen strand, says how far the result goes and sends the choices', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(TfSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: { question: 'Como decidem?' } }))
    expect(text()).toContain(t('labiia.ai.spec.tf.strandHelp.construtivista'))
    expect(text()).toContain(t('labiia.ai.spec.tf.reach'))
    await click(button(t('labiia.ai.spec.tf.strands.straussiana'))!)
    expect(text()).toContain(t('labiia.ai.spec.tf.strandHelp.straussiana'))
    expect(text()).not.toContain(t('labiia.ai.spec.tf.strandHelp.construtivista'))
    await click(button(t('labiia.ai.spec.depthDeep'))!)
    type(document.querySelector<HTMLTextAreaElement>(`textarea[placeholder="${t('labiia.ai.spec.tf.watchPlaceholder')}"]`)!, 'resiliência')
    // What will be sent shows the field too.
    await click(button(t('labiia.ai.preview.open'))!)
    expect(text()).toContain('resiliência')
    await click(button(t('labiia.ai.preview.close'))!)
    await runThroughWarning()
    const [kind, sent] = onStart.mock.calls[0] as unknown as ['tf', TfSpec]
    expect(kind).toBe('tf')
    expect(sent).toMatchObject({ question: 'Como decidem?', vertente: 'straussiana', depth: 'aprofundada', vigilancia: 'resiliência', documents: ['d1'], secondary: { effort: 'high' } })
  })

  it('a discourse analysis names its approach, starts panoramic and sends the choices', async () => {
    const onStart = vi.fn(async () => 'id')
    await render(createElement(AdSpecDialog, { onClose: () => {}, data: projectData(), onStart, initial: {} }))
    expect(text()).toMatch(/Fairclough/)
    expect(text()).toContain(t('labiia.ai.spec.ad.questionHelp'))
    expect(text()).toContain(t('labiia.ai.spec.ad.readingHelp.panoramica', { max: 8 }))
    // Without a question there is nothing to run.
    expect(runButton().disabled).toBe(true)
    type(document.querySelector<HTMLTextAreaElement>(`textarea[placeholder="${t('labiia.ai.spec.ad.questionPlaceholder')}"]`)!, 'Como se justifica o fechamento?')
    await click(button(t('labiia.ai.spec.ad.readings.intensiva'))!)
    expect(text()).toContain(t('labiia.ai.spec.ad.readingHelp.intensiva', { max: 14 }))
    await runThroughWarning()
    const [kind, sent] = onStart.mock.calls[0] as unknown as ['ad', AdSpec]
    expect(kind).toBe('ad')
    expect(sent).toMatchObject({ question: 'Como se justifica o fechamento?', leitura: 'intensiva' })
    // An empty criterion is not sent.
    expect(sent).not.toHaveProperty('criterio')
  })

  it('thematic warning declares the name-finding calls when anonymising', async () => {
    await render(createElement(AtrSpecDialog, { onClose: () => {}, data: projectData(), onStart: vi.fn(), initial: { ...atrInitial, anonymize: true } }))
    await click(runButton())
    expect(document.querySelector('.labiia-ai-run-warning')!.textContent).toContain(t('labiia.ai.runWarning.extraAnonymize', { count: 1 }))
  })

  it('a click outside the settings screen keeps it open; Escape closes it', async () => {
    const onClose = vi.fn()
    await render(createElement(AtrSpecDialog, { onClose, data: projectData(), onStart: vi.fn(), initial: atrInitial }))
    await click(document.querySelector<HTMLElement>('.modal-overlay')!)
    expect(onClose).not.toHaveBeenCalled()
    const frame = document.querySelector<HTMLElement>('.labiia-ai-spec')!
    expect(document.activeElement).toBe(frame)
    // The warning takes the focus, and its Escape only goes back to the settings.
    await click(runButton())
    const warning = document.querySelector<HTMLElement>('.labiia-ai-run-warning')!
    expect(document.activeElement).toBe(warning)
    act(() => { warning.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    await flush()
    expect(document.querySelector('.labiia-ai-run-warning')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    act(() => { frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('startRun', () => {
  const main = { service: 'openai' as const, model: 'gpt-small', effort: 'xhigh' as const }
  const acSpec = (over: Partial<AcSpec> = {}): AcSpec => ({
    question: 'Que serviços aparecem?',
    mode: 'project',
    source: 'documents',
    documents: ['d1'],
    codes: [],
    includeSubcodes: true,
    categoryCodes: ['a'],
    multilabel: false,
    main,
    anonymize: false,
    ...over
  })

  it('gives the manifest the project id and start time, adds the analysis and asks for AI Results', async () => {
    const id = await startRun('ac', acSpec(), projectData())
    expect(id).toMatch(/^ac-\d{14}-[0-9a-f]{8}$/)
    expect(ai.runStart).toHaveBeenCalledOnce()
    const [runSpec, manifest, files] = ai.runStart.mock.calls[0] as unknown as [{ id: string; kind: string }, Record<string, unknown>, { path: string; area?: string }[]]
    const projectId = useAiState.getState().ai!.projectId
    expect(projectId).toBeTruthy()
    expect(manifest.projectId).toBe(projectId)
    expect(typeof manifest.createdAt).toBe('string')
    expect(Number.isNaN(Date.parse(manifest.createdAt as string))).toBe(false)
    expect(runSpec).toMatchObject({ id, kind: 'ac' })
    expect(files.map((f) => [f.area ?? 'corpus', f.path])).toEqual([
      ['programa', 'unidades.jsonl'],
      ['programa', 'livro-de-categorias.json'],
      ['corpus', 'U.txt']
    ])
    expect(useAiState.getState().ai!.analyses).toEqual([
      expect.objectContaining({ id, kind: 'ac', createdAt: manifest.createdAt, service: 'openai', model: 'gpt-small', status: 'running', proposalsDelivered: false })
    ])
    expect(useProjectStore.getState().isDirty).toBe(true)
    expect(useAiResultsRequest.getState()).toEqual({ runId: id, seq: 1 })
  })

  it('a thematic analysis gets the project id too', async () => {
    const spec: AtrSpec = { question: 'Q?', source: 'documents', documents: ['d1'], codes: [], includeSubcodes: true, depth: 'essencial', main, anonymize: true }
    await startRun('atr', spec, projectData())
    const manifest = ai.runStart.mock.calls[0][1] as unknown as Record<string, unknown>
    expect(manifest).toMatchObject({ projectId: useAiState.getState().ai!.projectId, question: 'Q?', service: 'openai', model: 'gpt-small' })
    expect(Array.isArray(manifest.sources)).toBe(true)
    // The call ceiling is sized from the top of the range, so a run inside the range never stops at it.
    const runSpec = ai.runStart.mock.calls[0][0] as unknown as { estimatedCalls: number }
    // The corpus files go to the helper relative to their folder.
    const sent = ai.runStart.mock.calls[0][2] as unknown as { path: string; text: string; area?: string }[]
    const files = sent.filter((f) => !f.area).map((f) => ({ path: `corpus/${f.path}`, text: f.text }))
    const estimate = estimateAtr(spec, { files, manifest: manifest as never })
    expect(runSpec.estimatedCalls).toBe(estimate.callsMax + estimate.anonymize)
    expect(estimate.callsMax).toBeGreaterThan(estimate.calls)
  })

  it('a category without a definition stops the start with a clear message', async () => {
    const start = startRun('ac', acSpec({ categoryCodes: ['a', 'b'] }), projectData())
    await expect(start).rejects.toBeInstanceOf(StartRunError)
    const error = await start.catch((e) => e)
    expect(startErrorText(error)).toContain('Escola')
    expect(ai.runStart).not.toHaveBeenCalled()
    expect(useAiState.getState().ai).toBeNull()
  })

  it('a project opened while the run starts does not get its index entry', async () => {
    const before = { creatingUserGUID: 'u1', creationDateTime: '2026-01-01T00:00:00Z' }
    ai.runStart.mockImplementationOnce(async () => {
      useProjectStore.setState({ creatingUserGUID: 'u2', creationDateTime: '2026-02-02T00:00:00Z', filePath: 'C:/outro.qdpx' })
    })
    const id = await startRun('ac', acSpec(), projectData())
    expect(ai.runStart).toHaveBeenCalledOnce()
    // The started project keeps its id and the other project gets no entry.
    const state = useAiState.getState()
    expect(state.owner).toBe(`${before.creatingUserGUID}|${before.creationDateTime}`)
    expect(state.ai!.analyses).toEqual([])
    expect(useAiResultsRequest.getState().seq).toBe(0)
    expect(id).toMatch(/^ac-/)
  })

  it('a refused start adds nothing to the project and shows the helper reason', async () => {
    ai.runStart.mockRejectedValueOnce('labiia.ai.tooManyRuns')
    const error = await startRun('ac', acSpec(), projectData()).catch((e) => e)
    expect(startErrorText(error)).toBe(t('labiia.ai.tooManyRuns'))
    expect(useAiState.getState().ai?.analyses ?? []).toEqual([])
    // A backend text that is not a message key is never shown as is.
    expect(startErrorText(new Error('io-error: C:/x'))).toBe(t('labiia.ai.spec.startFailed'))
  })
})

describe('AI analysis settings: what will be sent', () => {
  const field = (label: string) =>
    [...document.querySelectorAll('.labiia-ai-preview label')].find((l) => l.textContent === label)!.querySelector('input')!
  const write = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  beforeEach(() => localStorage.clear())

  it('shows the material and the instructions, finds a word and sends nothing; money only with a typed price', async () => {
    await render(createElement(AcSpecDialog, { onClose: () => {}, data: projectData(), initial: acInitial }))
    await click(button(t('labiia.ai.preview.open'))!)
    const dialog = document.querySelector('.labiia-ai-preview')!
    expect(dialog.textContent).toContain(SAUDE)
    expect(dialog.textContent).toContain('Entrevista 1.txt')
    write(dialog.querySelector<HTMLInputElement>('input[type="search"]')!, 'saude')
    expect(dialog.querySelector('mark')!.textContent).toBe('saúde')
    expect(dialog.querySelector('[data-testid="preview-matches"]')!.textContent).toBe(t('labiia.ai.preview.matchOf', { at: '1', total: '1' }))
    expect(dialog.querySelector('[data-testid="preview-cost"]')).toBeNull()
    write(field(t('labiia.ai.preview.priceIn')), '2,5')
    write(field(t('labiia.ai.preview.priceOut')), '10')
    expect(dialog.querySelector('[data-testid="preview-cost"]')).not.toBeNull()
    await click(button(t('labiia.ai.preview.instructions'))!)
    expect(dialog.textContent).toContain('Falas sobre saúde.')
    expect(ai.runStart).not.toHaveBeenCalled()
    expect(ai.complete).not.toHaveBeenCalled()
    await click(button(t('labiia.ai.preview.close'))!)
    expect(document.querySelector('.labiia-ai-preview')).toBeNull()
  })
})
