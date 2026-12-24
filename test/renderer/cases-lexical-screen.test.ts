// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { i18n } from '../../src/renderer/i18n'
import type { AnalysisInitData, Code, TextSource } from '../../src/renderer/models/types'
import { LexicalAnalysisTab } from '../../src/renderer/components/Lexical/LexicalAnalysisTab'
import { LEXICAL_TESTS } from '../../src/renderer/components/Lexical/lexical-catalog'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
vi.hoisted(() => Object.assign(globalThis, { WebGLRenderingContext: class {}, WebGL2RenderingContext: class {} }))

const api = { platform: 'win32', sendAnalysisAction: vi.fn(), lexical: { onRunProgress: () => () => undefined } }

let root: Root
let host: HTMLElement
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const press = async (element: HTMLElement) => { await act(async () => element.click()); await tick() }
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!
const checkbox = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent === label)?.querySelector('input')
const options = () => [...host.querySelectorAll('[role="radio"]')].map((r) => r.textContent)

const TALK = 'Moderadora: como foi?\nAna: foi bom.\nModeradora: e depois?\nAna: melhorou.'
const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const at = (part: string) => ({ startPosition: TALK.indexOf(part), endPosition: TALK.indexOf(part) + part.length })

beforeEach(async () => {
  Object.assign(window, { api })
  vi.clearAllMocks()
  await i18n.changeLanguage('pt-BR')
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useTagStore.setState({ tags: [], categories: [] })
  useCodeStore.setState({ codes: [] })
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
  useDocumentStore.setState({ sources: [{ guid: 'T', name: 'Grupo.txt', sourceType: 'text', selections: [] }] as unknown as TextSource[], sourceContents: { T: TALK }, folders: [], sourceFolder: {} })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function open() {
  const data = { toolType: 'x', theme: 'light', sources: [], tags: [], categories: [], codes: [], folders: [], tagMembers: {}, sourceContents: {}, sourceSelections: {} } as unknown as AnalysisInitData
  const test = LEXICAL_TESTS.find((d) => d.engine === 'app')!
  act(() => root.render(createElement(LexicalAnalysisTab, { test, data, inTab: { onClose: () => undefined, onSaved: () => undefined } })))
  await tick()
}

const save = async () => {
  await press(button('Salvar análise'))
  await press([...host.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Salvar')!)
  return api.sendAnalysisAction.mock.calls[0][1].config
}

describe('who is read, on the screen of a lexical analysis', () => {
  it('offers to ignore labels in a conversation without cases, and records it only when on', async () => {
    await open()
    expect(options()).toEqual(['Documento', 'Código'])
    expect(checkbox('Só falas de participantes')).toBeUndefined()
    expect(checkbox('Ignorar rótulos de falante e marcas de tempo')!.checked).toBe(false)
    const config = await save()
    expect(['participantsOnly', 'ignoreLabels', 'unit'].filter((k) => k in config)).toEqual([])
  })

  it('with cases, offers participants only and a text per case in each document, and saves the choices', async () => {
    useCodeStore.setState({ codes: [{ ...code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana'), code('MOD', 'Moderadora')]), isCodable: false }] })
    useLabiiaState.setState({ data: { ...EMPTY_DATA, cases: {
      ANA: { codeGuid: 'ANA', role: 'participant', aliases: [], wholeSourceGuids: [] },
      MOD: { codeGuid: 'MOD', role: 'moderator', aliases: [], wholeSourceGuids: [] }
    } } })
    useDocumentStore.setState({
      sources: [
        { guid: 'T', name: 'Grupo.txt', sourceType: 'text', selections: [
          { guid: '1', ...at('foi bom.'), codings: [{ guid: 'a', codeGuid: 'ANA' }] },
          { guid: '2', ...at('como foi?'), codings: [{ guid: 'b', codeGuid: 'MOD' }] }
        ] },
        { guid: 'L', name: 'Lei.txt', sourceType: 'text', selections: [] }
      ] as unknown as TextSource[],
      sourceContents: { T: TALK, L: 'Uma lei.' }
    })
    await open()
    expect(options()).toEqual(['Documento', 'Caso', 'Caso em cada documento', 'Código'])
    expect(host.textContent).toContain('2 textos entram na análise')

    await press(checkbox('Só falas de participantes')!)
    expect(host.textContent).toContain('1 texto entra na análise')
    expect(host.textContent).toContain('1 documento sem falantes identificados fica de fora')
    // It is not said to have no text, which it has.
    expect(host.textContent).not.toContain('não tem texto')

    await press([...host.querySelectorAll<HTMLElement>('[role="radio"]')][2])
    expect(host.textContent).toContain('1 texto entra na análise')
    expect(await save()).toMatchObject({ source: 'documents', unit: 'case-in-document', participantsOnly: true })
  })
})
