// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { i18n } from '../../src/renderer/i18n'
import type { AnalysisInitData, SurveyFormatData } from '../../src/renderer/models/types'
import { LexicalAnalysisTab, type LexicalSavedConfig } from '../../src/renderer/components/Lexical/LexicalAnalysisTab'
import { LEXICAL_TESTS } from '../../src/renderer/components/Lexical/lexical-catalog'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { labiiaData, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'

// "Text unit" in a lexical analysis: what each spreadsheet is, chosen here and
// kept by the project; what a saved analysis read, kept by the analysis; and
// the corpus that leaves for IRaMuTeQ.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The network figures draw with WebGL, which jsdom doesn't have.
vi.hoisted(() => Object.assign(globalThis, { WebGLRenderingContext: class {}, WebGL2RenderingContext: class {} }))

const api = {
  platform: 'win32',
  sendAnalysisAction: vi.fn(),
  labiiaExportCorpus: vi.fn(async (_content: string, _name: string) => 'C:/corpus.txt'),
  lexical: { onRunProgress: () => () => undefined }
}

let root: Root
let host: HTMLElement

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)
const press = async (element: HTMLElement) => { await act(async () => element.click()); await tick() }
const sheetSelect = () => host.querySelector<HTMLSelectElement>('select[aria-label="Unidade de texto de respostas.csv"]')

const survey: SurveyFormatData = {
  rawCsv: 'q',
  survey: {
    name: 'respostas.csv', columns: [], metadataColumnIds: [],
    questions: [{ id: 'q1', text: 'Como é?', rawText: 'Como é?', type: 'open-ended', columns: [] }],
    respondents: ['a água é cara', 'o posto fechou', ''].map((text, i) => ({ id: `r${i}`, displayName: `Pessoa ${i}`, metadata: {}, answers: { q1: text } }))
  }
}

let sheet: string

beforeEach(async () => {
  Object.assign(window, { api })
  vi.clearAllMocks()
  await i18n.changeLanguage('pt-BR')
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.setState({ codes: [] })
  useTagStore.setState({ tags: [], categories: [] })
  useDocumentStore.setState({ sources: [], sourceContents: {}, folders: [], sourceFolder: {} })
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
  useDocumentStore.getState().addSource('entrevista.txt', 'uma entrevista longa', 'text')
  sheet = useDocumentStore.getState().addSource('respostas.csv', 'q', 'survey', survey)
  useProjectStore.getState().markClean()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function open(savedConfig?: Partial<LexicalSavedConfig>) {
  const data = { toolType: 'x', theme: 'light', sources: [], tags: [], categories: [], codes: [], folders: [], tagMembers: {}, sourceContents: {}, sourceSelections: {} } as unknown as AnalysisInitData
  const test = LEXICAL_TESTS.find((d) => d.engine === 'app')!
  act(() => root.render(createElement(LexicalAnalysisTab, { test, data, savedConfig, inTab: { onClose: () => undefined, onSaved: () => undefined } })))
  await tick()
}

const savedBefore = (): Partial<LexicalSavedConfig> => ({
  guid: 'A', name: 'Antiga', source: 'documents', language: 'pt',
  docFilter: { sourceGuids: [], tagGuids: [], tagExcludeGuids: [] } as unknown as LexicalSavedConfig['docFilter']
})

describe('the text unit of a lexical analysis', () => {
  it('offers rows only with a spreadsheet, and cases only with cases', async () => {
    await open()
    const options = [...host.querySelectorAll('[role="radio"]')].map((r) => r.textContent)
    expect(options).toEqual(['Documento', 'Respondente (linha)', 'Código'])
    expect(host.textContent).toContain('2 textos entram na análise')
  })

  it('switches a spreadsheet to a text per row, keeps it in the project and records it on saving', async () => {
    await open()
    expect(sheetSelect()!.value).toBe('whole')
    await act(async () => {
      const select = sheetSelect()!
      select.value = 'row'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await tick()
    expect(labiiaData().tables[sheet]).toEqual({ lexicalUnit: 'row' })
    expect(useProjectStore.getState().isDirty).toBe(true)
    expect(host.textContent).toContain('3 textos entram na análise')
    expect(host.textContent).toContain('1 linha sem texto fica de fora')

    await press(button('Salvar análise')!)
    await press([...host.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Salvar')!)
    const config = api.sendAnalysisAction.mock.calls[0][1].config
    expect(config).toMatchObject({ source: 'documents', tableUnits: { [sheet]: 'row' } })
    expect('unit' in config).toBe(false)
  })

  it('leaves an analysis saved before as it was, says it differs and changes it only when asked', async () => {
    useLabiiaState.setState({ data: { ...EMPTY_DATA, tables: { [sheet]: { lexicalUnit: 'row' } } } })
    await open(savedBefore())
    expect(sheetSelect()!.value).toBe('whole')
    expect(host.textContent).toContain('2 textos entram na análise')
    expect(host.textContent).toContain('difere do projeto')
    expect(button('Salvo')!.disabled).toBe(true)

    await press(button('Usar a escolha do projeto')!)
    expect(sheetSelect()!.value).toBe('row')
    expect(button('Atualizar análise')!.disabled).toBe(false)
  })

  it('does not change a saved analysis when the project’s choice changes', async () => {
    await open({ ...savedBefore(), tableUnits: { [sheet]: 'row' } })
    expect(sheetSelect()!.value).toBe('row')
    await act(async () => useLabiiaState.setState({ data: { ...EMPTY_DATA, tables: { [sheet]: { lexicalUnit: 'whole' } } } }))
    await tick()
    expect(sheetSelect()!.value).toBe('row')
    expect(host.textContent).toContain('difere do projeto')
  })

  it('exports the chosen texts for IRaMuTeQ', async () => {
    useLabiiaState.setState({ data: { ...EMPTY_DATA, tables: { [sheet]: { lexicalUnit: 'row' } } } })
    await open()
    await press(button('Exportar corpus (IRaMuTeQ)…')!)
    const [content, name] = api.labiiaExportCorpus.mock.calls[0]
    expect(content.split('\n').filter((l) => l.startsWith('****'))).toEqual([
      '**** *doc_entrevistatxt', '**** *doc_respostascsv', '**** *doc_respostascsv'
    ])
    expect(name).toBe('corpus.txt')
    expect(host.textContent).toContain('Corpus salvo em C:/corpus.txt')
  })
})
