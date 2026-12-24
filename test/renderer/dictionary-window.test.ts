// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { i18n } from '../../src/renderer/i18n'
import type { Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useUndoStore, startUndoAfresh } from '../../src/renderer/stores/undo-store'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { documentFilterFromConfig } from '../../src/renderer/components/Analysis/documents-filter'
import { applyCoding, chosenOccurrences, newCodings, planCoding, suggestedTarget, type Extent, type Target } from '../../src/renderer/labiia/dictionary/coding'
import type { SavedDictionaryConfig } from '../../src/renderer/labiia/dictionary/config'
import { DictionaryTab } from '../../src/renderer/labiia/dictionary/DictionaryTab'
import { dictionaryReportHtml } from '../../src/renderer/labiia/dictionary/report-html'
import { readDocuments } from '../../src/renderer/labiia/dictionary/reading'
import { runDictionary, termRows } from '../../src/renderer/labiia/dictionary/run'
import { passageColumns, passageRows } from '../../src/renderer/labiia/dictionary/tables'
import { localSnapshot } from '../../src/renderer/labiia/redaction/ask'
import { MASK } from '../../src/renderer/labiia/redaction/mask'
import { OutputMask } from '../../src/renderer/labiia/redaction/output'
import { maskTable } from '../../src/renderer/labiia/redaction/table'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const code = (guid: string, name: string): Code => ({ guid, name, isCodable: true, color: '#888888', children: [] })
const A = 'A escola fechou. A escola da vila é boa.\n\nO posto abriu 😀. A saúde melhorou e a escola também.'
const sources = () => useDocumentStore.getState().sources
const codings = () => sources().flatMap((s) => s.selections.flatMap((x) => x.codings.map((c) =>
  [s.guid, c.codeGuid, [...(useDocumentStore.getState().sourceContents[s.guid] ?? '')].slice(x.startPosition, x.endPosition).join('')])))

function load(selections: PlainTextSelection[] = []): void {
  useProjectStore.setState({ creatingUserGUID: 'u1', checkoutMarker: null, newerFormat: null, filePath: null } as never)
  useDocumentStore.setState({ sources: [{ guid: 'A', name: 'Fala', sourceType: 'text', selections } as TextSource], sourceContents: { A }, folders: [], sourceFolder: {} })
  useCodeStore.getState().setCodes([code('EDU', 'Educação')])
  loadLabiiaState(undefined)
  startUndoAfresh()
}
const terms = { categories: [{ id: 'e', name: 'educação', terms: 'escola' }, { id: 's', name: 'Saúde', terms: 'posto\nsaúde' }] }
const OPTIONS = { ignoreAccents: false, longestOnly: false }
const run = () => runDictionary(readDocuments(buildAnalysisInitData('dictionary'), documentFilterFromConfig(undefined), { unit: 'document' }), terms, OPTIONS)
const targets = (): Map<string, Target> => new Map(terms.categories.map((c) => [c.id, suggestedTarget(c.name, useCodeStore.getState().codes)]))

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  load()
})

describe('coding what was found', () => {
  const plan = (extent: Extent) => { const r = run(); return planCoding(r, chosenOccurrences(r, {}, true), targets(), extent, undefined, sources()) }

  it('goes to the code of the same name, or to a new one, and one Undo takes everything back', async () => {
    expect([...targets().values()]).toEqual([{ kind: 'code', guid: 'EDU' }, { kind: 'new', name: 'Saúde' }])
    expect(await applyCoding(plan('expression'))).toEqual({ passages: 5, codes: 2 })
    const created = useCodeStore.getState().codes.find((c) => c.name === 'Saúde')!.guid
    expect(codings()).toEqual([
      ['A', 'EDU', 'escola'], ['A', 'EDU', 'escola'], ['A', 'EDU', 'escola'], ['A', created, 'posto'], ['A', created, 'saúde']
    ])
    // The history has names and counts, never the text.
    const { events } = useLabiiaState.getState()
    expect(events.map((e) => [e.action, e.target?.name, e.counts])).toEqual([['dictionary', 'Educação', { passages: 3 }], ['dictionary', 'Saúde', { passages: 2 }]])
    expect(JSON.stringify(events)).not.toContain('posto')

    useUndoStore.getState().undo()
    expect(codings()).toEqual([])
    expect(useCodeStore.getState().codes.map((c) => c.name)).toEqual(['Educação'])
  })

  it('marks the sentence or the paragraph, once however many terms are in it', () => {
    const texts = (extent: Extent) => plan(extent).map((p) => p.passages.map((x) => x.text))
    expect(texts('sentence')).toEqual([
      ['A escola fechou.', 'A escola da vila é boa.', 'A saúde melhorou e a escola também.'], ['O posto abriu 😀.', 'A saúde melhorou e a escola também.']
    ])
    expect(texts('paragraph')).toEqual([
      ['A escola fechou. A escola da vila é boa.', 'O posto abriu 😀. A saúde melhorou e a escola também.'], ['O posto abriu 😀. A saúde melhorou e a escola também.']
    ])
  })

  it('keeps what was coded by hand and does not code the same passage twice', async () => {
    load([{ guid: 'mine', startPosition: 2, endPosition: 8, codings: [{ guid: 'm', codeGuid: 'EDU' }] } as PlainTextSelection])
    const plans = plan('expression')
    expect(plans.map((p) => p.passages.filter((x) => x.coded).length)).toEqual([1, 0])
    expect(newCodings(plans)).toBe(4)
    expect((await applyCoding(plans)).passages).toBe(4)
    expect(sources()[0].selections[0]).toMatchObject({ guid: 'mine', codings: [{ guid: 'm' }] })
    expect(newCodings(plan('expression'))).toBe(0)
  })

  it('takes only what was accepted unless asked otherwise, and never what was excluded', () => {
    const r = run()
    const decisions = { [r.occurrences[0].key]: 'accepted', [r.occurrences[1].key]: 'excluded' } as const
    expect(chosenOccurrences(r, decisions, false)).toHaveLength(1)
    expect(chosenOccurrences(r, decisions, true)).toHaveLength(4)
  })

  it('in a Word document marks its paragraphs, whose lines the page breaks, and sentences across lines', () => {
    const pdf = 'A escola da\nvila fechou. O posto\nabriu.\nOutro parágrafo da escola.'
    useDocumentStore.setState({ sources: [{ guid: 'A', name: 'E.docx', sourceType: 'pdf', selections: [] } as unknown as TextSource], sourceContents: { A: pdf } })
    const r = run()
    const texts = (extent: Extent) => planCoding(r, chosenOccurrences(r, {}, true), targets(), extent, { A: [[0, 39], [40, 66]] }, sources())[0].passages.map((p) => p.text)
    expect(texts('paragraph')).toEqual(['A escola da\nvila fechou. O posto\nabriu.', 'Outro parágrafo da escola.'])
    expect(texts('sentence')).toEqual(['A escola da\nvila fechou.', 'Outro parágrafo da escola.'])
  })

  it('changes nothing in a project someone else is using', async () => {
    const plans = plan('expression')
    useProjectStore.setState({ checkoutMarker: { userName: 'outra' } as never, promptCheckoutConflict: vi.fn() })
    expect(await applyCoding(plans)).toEqual({ passages: 0, codes: 0 })
    expect(codings()).toEqual([])
    expect(useCodeStore.getState().codes).toHaveLength(1)
  })
})

it('an exported table hides sensitive passages, their context and the terms found only in them', async () => {
  // The sentence about health is sensitive.
  const at = [...A.slice(0, A.indexOf('A saúde'))].length
  load([{ guid: 'secret', startPosition: at, endPosition: at + 'A saúde melhorou'.length, codings: [{ guid: 'c', codeGuid: 'EDU' }] } as PlainTextSelection])
  useLabiiaState.setState({ data: { ...EMPTY_DATA, redaction: { ...EMPTY_DATA.redaction, sensitiveCodeGuids: ['EDU'] } } })
  const mask = new OutputMask((await localSnapshot())!)
  const result = run()
  const table = maskTable(mask, { rows: passageRows(result, {}, undefined), columns: passageColumns(result, 'document'), title: 'T' })
  const cells = table.rows.map((r) => table.columns.map((c) => c.get(r)))
  const context = (id: string) => table.rows.map((r) => String(table.columns.find((c) => c.id === id)!.get(r)))
  expect(context('match')).toEqual(['escola', 'escola', 'posto', MASK, 'escola'])
  expect(context('left').at(-1)).not.toContain('melhorou')
  expect(context('right')[2]).not.toContain('melhorou')
  expect(JSON.stringify(cells)).not.toContain('melhorou')
  const forms = termRows(result, {}, (o) => mask.text({ sourceGuid: o.sourceGuid, cell: o.cell }, o.match, o.start) === o.match)
  expect(forms.map((r) => [r.term, r.found, r.forms])).toEqual([['escola', 3, ['escola']], ['posto', 1, ['posto']], ['saúde', 1, []]])
})

describe('the tab', () => {
  let root: Root
  let host: HTMLDivElement
  const saved: { config: SavedDictionaryConfig }[] = []

  beforeEach(() => {
    saved.length = 0
    ;(window as unknown as { api: unknown }).api = {
      sendAnalysisAction: (_: string, payload: { config: SavedDictionaryConfig }) => saved.push(payload), askConfirm: async () => true, showMessage: vi.fn()
    }
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => { root.unmount() })
    host.remove()
  })

  const open = async (savedConfig?: SavedDictionaryConfig) => {
    await act(async () => {
// Taken off the screen and put back, the tab still counts what was saved.
      root.render(createElement(StrictMode, null, createElement(DictionaryTab, { key: String(Math.random()), data: buildAnalysisInitData('dictionary'), savedConfig, inTab: { onClose: () => {}, onSaved: () => {} } })))
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
  }
  const field = (selector: string, i = 0) => host.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(selector)[i]
  /** Letter by letter, as a person does. */
  const type = async (selector: string, text: string, i = 0) => {
    for (const letter of text) {
      await act(async () => {
        const el = field(selector, i)
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, el.value + letter)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
  }
  const press = async (label: string | RegExp) => {
    const b = [...host.querySelectorAll('button')].find((x) => (typeof label === 'string' ? x.textContent?.trim() === label : label.test(x.textContent ?? '')))
    if (!b) throw new Error(`no button ${label}: ${[...host.querySelectorAll('button')].map((x) => x.textContent).join(' | ')}`)
    expect(b.disabled).toBe(false)
    await act(async () => { b.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  }
  const body = () => [...host.querySelectorAll('.labiia-grid-body-row')].map((r) => [...r.querySelectorAll('[role=gridcell]')].map((c) => c.textContent))

  it('keeps what is typed as typed, counts it, and the review changes the counts and is saved', async () => {
    await open()
    await type('.labiia-dictionary-name input', 'Educação')
    await type('textarea', 'escola da vila; posto\nesc*')
    expect(field('textarea').value).toBe('escola da vila; posto\nesc*')
    expect([...host.querySelectorAll('.labiia-dictionary-form')].map((x) => x.textContent)).toEqual(['escola da vila', 'posto', 'esc*'])
    await press('Executar')
    expect(body()).toEqual([['Fala', '19', '5', '5']])

    // A number opens its passages; what is excluded leaves the counts.
    await act(async () => { host.querySelector<HTMLElement>('.labiia-grid-cell.link')!.click() })
    expect(body().map((r) => [r[0], r[2], r[4]])).toEqual([
      ['Por revisar', 'esc*', 'escola'], ['Por revisar', 'esc*', 'escola'], ['Por revisar', 'escola da vila', 'escola da vila'], ['Por revisar', 'escola da vila', 'posto'], ['Por revisar', 'esc*', 'escola']
    ])
    const row = host.querySelectorAll('.labiia-grid-body-row')[0]
    await act(async () => { row.querySelector('[role=rowheader]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await press('Excluir da contagem: 1 selecionado')
    await press('Tabela')
    expect(body()).toEqual([['Fala', '19', '4', '4', '5']])

    // Another term: the result says it is old, and running again keeps the review.
    await type('textarea', '\nboa')
    expect(host.textContent).toContain('mudaram depois deste resultado')
    await press('Executar de novo')
    expect(host.textContent).not.toContain('mudaram depois deste resultado')
    expect(body()).toEqual([['Fala', '19', '5', '5', '6']])

    await press('Salvar análise')
    await press('Salvar')
    const { config } = saved[0]
    expect(Object.values(config.decisions!)).toEqual(['excluded'])
    // The texts and what was found in them are not kept a second time in the project.
    expect(JSON.stringify(config)).not.toContain('fechou')

    // Opened again, it is counted again, and says when the texts are others.
    await open({ ...config, guid: 'g', name: 'Minha' })
    expect(body()).toEqual([['Fala', '19', '5', '5', '6']])
    expect(host.textContent).not.toContain('Os textos mudaram')
    await act(async () => { useDocumentStore.setState({ sourceContents: { A: `${A} Outra escola.` } }) })
    await open({ ...config, guid: 'g', name: 'Minha' })
    expect(body()).toEqual([['Fala', '21', '6', '6', '7']])
    expect(host.textContent).toContain('Os textos mudaram')
    const html = dictionaryReportHtml(config)
    expect(html).toContain('<td>Fala</td><td class="num">21</td><td class="num">6</td><td class="num">6</td><td class="num">7</td>')
  })

  it('codes from the window what is asked for', async () => {
    await open({ guid: 'g', name: 'X', dictionary: terms, signature: 'x' })
    await press('Codificar os trechos…')
    expect(host.textContent).toContain('Nenhum trecho foi aceito ainda')
    await act(async () => { host.querySelector<HTMLInputElement>('.labiia-dictionary-dialog input[type=checkbox]')!.click() })
    await press('O parágrafo')
    await press(/^Codificar 3 trechos$/)
    expect(codings()).toHaveLength(3)
    expect(host.textContent).toContain('3 codificações feitas')
    // What was coded doesn't make the result old.
    expect(host.textContent).not.toContain('mudaram depois deste resultado')
  })

  it.each([['es', 'Diccionario', 'Ejecutar de nuevo'], ['en', 'Dictionary', 'Run again']])('is all in %s, with no key and no word of another language left', async (language, name, again) => {
    await i18n.changeLanguage(language)
    await open({ guid: 'g', name: 'X', dictionary: terms, signature: 'x' })
    expect(host.textContent).toContain(name)
    expect(host.textContent).toContain(again)
    expect(host.textContent).not.toMatch(/labiia\.|\{\{|Executar|Ocorrências|Dicionário/)
  })
})
