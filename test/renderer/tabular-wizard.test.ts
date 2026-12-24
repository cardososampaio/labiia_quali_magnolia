// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { i18n } from '../../src/renderer/i18n'
import type { SurveyFormatData } from '../../src/renderer/models/types'
import { TabularImportQueue, queueTabularImport, useTabularImports } from '../../src/renderer/labiia/tabular-import/TabularImportQueue'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { releaseTable } from '../../src/renderer/labiia/tabular-import/reader'
import { labiiaData, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'

// The import assistant goes through its four steps, keeps what was chosen on
// the way back, and does not import a table with text until the person says
// what a text is for the lexical analyses.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../src/renderer/labiia/tabular-import/reader', () => ({
  readTable: vi.fn(async () => ({
    kind: 'delimited',
    delimiter: ';',
    encoding: 'utf-8',
    sheets: [],
    sheet: 0,
    rows: [
      ['id', 'relato', 'sexo'],
      ['1', 'O posto de saúde fica longe e o atendimento demora muito.', 'F'],
      ['2', 'A escola fechou e agora as crianças estudam longe de casa.', 'M']
    ]
  })),
  releaseTable: vi.fn(async () => undefined),
  toCsv: (rows: string[][]) => rows.map((r) => r.join(',')).join('\n')
}))

let root: Root
let host: HTMLElement

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 60)) })
const buttons = () => [...host.querySelectorAll('button')]
const button = (label: string) => buttons().find((b) => b.textContent === label)!
const press = async (element: HTMLElement) => { await act(async () => element.click()); await tick() }

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useTagStore.setState({ tags: [], categories: [] })
  useDocumentStore.setState({ sources: [], sourceContents: {}, folders: [], sourceFolder: {} })
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
  useTabularImports.setState({ waiting: [] })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('the import assistant', () => {
  it('imports a table after the four steps and the choice for the lexical analyses', async () => {
    const imported = vi.fn()
    act(() => root.render(createElement(TabularImportQueue, { onImported: imported })))
    act(() => { queueTabularImport({ name: 'relatos.csv', extension: 'csv', content: '', sheetToken: 't1' }) })
    await tick()
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    expect(host.textContent).toContain('Linhas: 2 · Colunas: 3')

    await press(button('Continuar'))
    const radios = () => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    expect(radios()[0].checked).toBe(true)
    await press(button('Continuar'))
    const role = host.querySelector<HTMLSelectElement>('select[aria-label="O que é: sexo"]')!
    expect(role.value).toBe('attribute')

    // Back and forth keeps what was changed.
    await act(async () => {
      role.value = 'ignore'
      role.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await press(button('Voltar'))
    await press(button('Continuar'))
    const again = host.querySelector<HTMLSelectElement>('select[aria-label="O que é: sexo"]')!
    expect(again.value).toBe('ignore')
    await act(async () => {
      again.value = 'attribute'
      again.dispatchEvent(new Event('change', { bubbles: true }))
    })

    await press(button('Continuar'))
    expect(host.textContent).toContain('2 registros serão importados.')
    expect(host.textContent).toContain('Atributos que serão criados: sexo')
    // Neither choice comes marked, and Import waits for one.
    expect(radios().filter((r) => r.name === 'lexical').map((r) => r.checked)).toEqual([false, false])
    expect(button('Importar').disabled).toBe(true)
    await press(radios().filter((r) => r.name === 'lexical')[1])
    expect(button('Importar').disabled).toBe(false)
    await press(button('Importar'))

    const [source] = useDocumentStore.getState().sources
    expect(source.name).toBe('relatos')
    expect((source.formatData as SurveyFormatData).survey.respondents).toHaveLength(2)
    expect(labiiaData().tables[source.guid]).toEqual({ lexicalUnit: 'whole' })
    expect(useTagStore.getState().tags.map((t) => t.value).sort()).toEqual(['F', 'M'])
    expect(imported).toHaveBeenCalledOnce()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })

  it('closes on Escape without changing the project, and only takes spreadsheets', async () => {
    act(() => root.render(createElement(TabularImportQueue, { onImported: () => {} })))
    expect(queueTabularImport({ name: 'a.txt', extension: 'txt', content: 'x' })).toBe(false)
    act(() => { queueTabularImport({ name: 'a.csv', extension: 'csv', content: '', sheetToken: 't2' }) })
    await tick()
    await act(async () => {
      host.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(useDocumentStore.getState().sources).toEqual([])
  })

  it('drops a file chosen for a project that was then closed', async () => {
    act(() => root.render(createElement(TabularImportQueue, { onImported: () => {} })))
    act(() => { queueTabularImport({ name: 'a.csv', extension: 'csv', content: '', sheetToken: 't3' }) })
    await tick()
    await act(async () => {
      useProjectStore.getState().loadProject({ name: 'Q', origin: '', users: [], filePath: 'C:/q.qdpx' })
    })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(useTabularImports.getState().waiting).toEqual([])
    expect(releaseTable).toHaveBeenCalledWith('t3')
  })
})
