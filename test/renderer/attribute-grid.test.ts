import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { i18n } from '../../src/renderer/i18n'
import type { SurveyData, TagCategory, TextSource } from '../../src/renderer/models/types'
import { applyEdits, saveAttribute, applySheet, draftOf } from '../../src/renderer/labiia/attributes/attribute-grid-actions'
import { exportColumns, gridColumns, gridLabels } from '../../src/renderer/labiia/attributes/attribute-grid-columns'
import {
  createValueIndex, documentSubjects, gridAttributes, planCell, respondentSubjects, shownLocale,
  type CellPlan, type GridAttribute, type GridSubject
} from '../../src/renderer/labiia/attributes/attribute-grid-model'
import { guessMatch, planSheet, sheetColumns, type SheetPlan } from '../../src/renderer/labiia/attributes/attribute-sheet'
import { assignMany, valuesOf } from '../../src/renderer/labiia/attributes/subjects'
import { EMPTY_DATA, normalizeState } from '../../src/renderer/labiia/state/model'
import { labiiaData, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { tableCsv, tableData } from '../../src/renderer/labiia/tables/export'
import { toGrid, type Grid } from '../../src/renderer/labiia/tabular-import/model'
import { localeOf } from '../../src/renderer/labiia/tabular-import/values'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { sortTagsForCategory } from '../../src/renderer/utils/sort-tags'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

// The grid shows each subject's own values, takes in only what fits the
// attribute, and a sheet taken out, changed and brought back changes exactly
// what was changed, in any of the three languages.

const doc = (guid: string, name: string): TextSource => ({ guid, name, sourceType: 'text', selections: [] }) as unknown as TextSource

const CATEGORIES: TagCategory[] = [
  { guid: 'CITY', name: 'Município', type: 'text' },
  { guid: 'AGE', name: 'Renda', type: 'numeric' },
  { guid: 'DAY', name: 'Data da entrevista', type: 'date' },
  { guid: 'REGION', name: 'Região', type: 'list', listOptions: ['Norte', 'Sul'] },
  { guid: 'SMOKES', name: 'Fumante', type: 'list', listOptions: ['Sim', 'Não'] },
  { guid: 'THEMES', name: 'Temas', type: 'list', listOptions: ['saúde', 'educação', 'renda'] },
  { guid: 'KIND', name: 'Tipo', type: 'text' }
]

const NAMES = ['João', 'Entrevista', 'Entrevista', 'María José', 'Ação; "final"']

function setUp(): void {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null })
  useCodeStore.getState().setCodes([])
  useDocumentStore.setState({
    sources: NAMES.map((n, i) => doc(`D${i}`, n)), sourceContents: {},
    folders: [{ guid: 'F', name: 'Campo', parentGuid: null }], sourceFolder: { D0: 'F' }
  })
  useTagStore.setState({ tags: [], categories: CATEGORIES })
  useLabiiaState.setState({
    data: {
      ...EMPTY_DATA,
      attributeMeta: {
        CITY: { cardinality: 'one' }, AGE: { cardinality: 'one' }, DAY: { cardinality: 'one' }, REGION: { cardinality: 'one' },
        SMOKES: { cardinality: 'one', display: 'boolean', trueOption: 'Sim' }, THEMES: { cardinality: 'many' }, KIND: { cardinality: 'one' }
      }
    },
    events: [], inEffect: []
  })
  const ref = (i: number) => ({ kind: 'document' as const, sourceGuid: `D${i}` })
  assignMany(NAMES.flatMap((_, i) => [
    { ref: ref(i), categoryGuid: 'CITY', value: 'São José' },
    { ref: ref(i), categoryGuid: 'AGE', value: '1500.5' },
    { ref: ref(i), categoryGuid: 'DAY', value: '2026-03-09' },
    { ref: ref(i), categoryGuid: 'REGION', value: 'Norte' },
    { ref: ref(i), categoryGuid: 'SMOKES', value: 'Sim' },
    { ref: ref(i), categoryGuid: 'THEMES', value: 'saúde' },
    { ref: ref(i), categoryGuid: 'THEMES', value: 'renda' },
    { ref: ref(i), categoryGuid: 'KIND', value: 'grupo' }
  ]))
}

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  setUp()
})

const subjects = (): GridSubject[] => {
  const d = useDocumentStore.getState()
  return documentSubjects(d.sources, d.folders, d.sourceFolder, () => 'Texto')
}
const attributes = (): GridAttribute[] => {
  const t = useTagStore.getState()
  return gridAttributes(t.categories, labiiaData().attributeMeta, createValueIndex()(t.tags), 'document')
}
const attribute = (guid: string): GridAttribute => attributes().find((a) => a.guid === guid)!
const key = (i: number): string => subjects()[i].key
const values = (i: number, guid: string): string[] => valuesOf({ kind: 'document', sourceGuid: `D${i}` }).get(guid) ?? []
const plan = (guid: string, i: number, written: string, language = 'pt'): CellPlan =>
  planCell(attribute(guid), key(i), written, localeOf(language), gridLabels())
const put = (guid: string, i: number, written: string): void => {
  const change = plan(guid, i, written)
  if (change.kind === 'same' || change.kind === 'invalid') throw new Error(change.kind)
  applyEdits([{ ref: subjects()[i].ref, categoryGuid: guid, change }], 'edit')
}

describe('who is in the grid', () => {
  it('shows a record only its own values, not those of its document', () => {
    const survey = { guid: 'S', name: 'Survey', sourceType: 'survey', selections: [], formatData: {
      survey: { respondents: [{ id: 'r1', displayName: 'Ana', rawRespondentId: '77', metadata: {}, answers: {} }] } as unknown as SurveyData
    } } as unknown as TextSource
    useTagStore.setState({ tags: [{ guid: 'T', name: 'Município:X', categoryGuid: 'CITY', value: 'X', memberSourceGuids: ['S'], memberCodeGuids: [] }] })
    const [row] = respondentSubjects(survey, 'Respondente')
    const city = gridAttributes(CATEGORIES, {}, createValueIndex()(useTagStore.getState().tags), 'respondent')[0]
    expect(row.identifier).toBe('77')
    expect(city.values.get(row.key)).toBeUndefined()
    // The survey as a whole is not a document of the grid.
    expect(documentSubjects([survey], [], {}, () => '')).toEqual([])
  })

  it('offers an attribute only for the subjects it applies to', () => {
    const offered = gridAttributes(CATEGORIES, { CITY: { cardinality: 'one', appliesTo: ['case'] } }, new Map(), 'document')
    expect(offered.map((a) => a.guid)).not.toContain('CITY')
  })
})

describe('what typing into a cell means', () => {
  it('reads a date day first or month first by language, and writes it as the attribute already does', () => {
    expect(plan('DAY', 0, '10/03/2026', 'pt')).toMatchObject({ kind: 'set', values: ['2026-03-10'] })
    expect(plan('DAY', 0, '10/03/2026', 'en')).toMatchObject({ kind: 'set', values: ['2026-10-03'] })
    expect(plan('DAY', 0, '09/03/2026', 'es')).toEqual({ kind: 'same' })
    expect(plan('DAY', 0, '31/02/2026')).toMatchObject({ kind: 'invalid', reason: 'date' })
    // A new day is stored in the one form, whatever the language it was typed in.
    useTagStore.setState({ tags: [] })
    expect(plan('DAY', 0, '10/03/2026')).toMatchObject({ values: ['2026-03-10'] })
    expect(plan('DAY', 0, '3/10/2026', 'en')).toMatchObject({ values: ['2026-03-10'] })
  })

  it('takes a number with a comma or a point and refuses a word', () => {
    expect(plan('AGE', 0, '1.500,5')).toEqual({ kind: 'same' })
    expect(plan('AGE', 0, '2,75')).toMatchObject({ values: ['2.75'] })
    expect(plan('AGE', 0, 'muito')).toMatchObject({ kind: 'invalid', reason: 'number' })
  })

  it('reads yes and no in any language into the two stored values', () => {
    for (const word of ['no', 'NÃO', '0', 'false']) expect(plan('SMOKES', 0, word)).toMatchObject({ values: ['Não'] })
    expect(plan('SMOKES', 0, 'sí')).toEqual({ kind: 'same' })
    expect(plan('SMOKES', 0, 'talvez')).toMatchObject({ kind: 'invalid', reason: 'boolean' })
  })

  it('says which values a closed list does not have yet', () => {
    expect(plan('REGION', 0, 'sul')).toMatchObject({ values: ['Sul'], newOptions: [] })
    expect(plan('REGION', 0, 'Leste')).toMatchObject({ values: ['Leste'], newOptions: ['Leste'] })
  })

  it('splits several values on ";" only where the attribute takes several', () => {
    expect(plan('THEMES', 0, 'renda; saúde')).toEqual({ kind: 'same' })
    expect(plan('THEMES', 0, 'renda; educação; renda')).toMatchObject({ values: ['renda', 'educação'] })
    expect(plan('CITY', 0, 'a; b')).toMatchObject({ values: ['a; b'] })
  })

  it('keeps "not stated" apart from empty, and drops it once there is a value', () => {
    put('CITY', 0, 'No informado')
    expect(values(0, 'CITY')).toEqual([])
    expect(labiiaData().attributeMeta.CITY.absent).toEqual({ [key(0)]: 'missing' })
    expect(plan('CITY', 0, 'Not stated')).toEqual({ kind: 'same' })
    put('CITY', 0, 'Manaus')
    expect(labiiaData().attributeMeta.CITY.absent).toBeUndefined()
    put('CITY', 0, 'Não se aplica')
    put('CITY', 0, '')
    expect(labiiaData().attributeMeta.CITY.absent).toBeUndefined()
  })
})

describe('changing the project', () => {
  it('makes each operation one step of Undo and one entry in the history', () => {
    startUndoAfresh()
    const change = plan('CITY', 0, 'Belém')
    expect(change.kind).toBe('set')
    applyEdits([0, 1].map((i) => ({ ref: subjects()[i].ref, categoryGuid: 'CITY', change: change as never })), 'fill')
    expect(useLabiiaState.getState().events).toMatchObject([{ scope: 'attribute', action: 'fill', counts: { values: 2, subjects: 2 } }])
    useUndoStore.getState().undo()
    expect(values(0, 'CITY')).toEqual(['São José'])
    expect(values(1, 'CITY')).toEqual(['São José'])
    expect(useUndoStore.getState().undoStack).toHaveLength(0)
  })

  it('changes nothing in a project someone else has checked out', () => {
    useProjectStore.setState({ checkoutMarker: { userName: 'Outra pessoa', checkedOutAt: '' } as never })
    const before = useTagStore.getState().tags
    expect(applyEdits([{ ref: subjects()[0].ref, categoryGuid: 'CITY', change: { kind: 'clear' } }], 'edit')).toBe(false)
    expect(saveAttribute(undefined, draftOf(undefined, 'Sim', 'Não'), 'pt')).toEqual({ error: 'readOnly' })
    expect(useTagStore.getState().tags).toBe(before)
  })

  it('refuses a type or a single value that the values there are would not fit', () => {
    const themes = { ...draftOf('THEMES', 'Sim', 'Não'), many: false }
    expect(saveAttribute('THEMES', themes, 'pt')).toEqual({ error: 'several', count: 5 })
    const city = { ...draftOf('CITY', 'Sim', 'Não'), type: 'numeric' as const }
    expect(saveAttribute('CITY', city, 'pt')).toEqual({ error: 'values', count: 1 })
    expect(saveAttribute(undefined, { ...draftOf(undefined, 'Sim', 'Não'), name: 'região' }, 'pt')).toEqual({ error: 'duplicate' })
  })

  it('creates a yes-or-no attribute with its description and where it applies', () => {
    const saved = saveAttribute(undefined, {
      ...draftOf(undefined, 'Sim', 'Não'), name: 'Retorno', type: 'yesno', description: 'Voltou?', appliesTo: ['case']
    }, 'pt')
    const guid = (saved as { guid: string }).guid
    expect(useTagStore.getState().categories.find((c) => c.guid === guid)).toMatchObject({ type: 'list', listOptions: ['Sim', 'Não'] })
    expect(labiiaData().attributeMeta[guid]).toEqual({
      cardinality: 'one', description: 'Voltou?', appliesTo: ['case'], display: 'boolean', trueOption: 'Sim'
    })
  })

  it('forgets what it knew of a deleted attribute, and Undo brings it back', () => {
    startUndoAfresh()
    useTagStore.getState().deleteCategory('CITY')
    expect(labiiaData().attributeMeta.CITY).toBeUndefined()
    useUndoStore.getState().undo()
    expect(labiiaData().attributeMeta.CITY).toEqual({ cardinality: 'one' })
  })
})

// ── The round trip ───────────────────────────────────────────────────

function exported() {
  const columns = gridColumns('document', attributes(), gridLabels(), false)
  const shown = columns.map((c) => c.id)
  return tableData(subjects(), exportColumns(columns, shown), 'Atributos')
}
/** As an Excel file is read back: every cell as text. */
const asWorkbook = (): string[][] => {
  const table = exported()
  return [table.columns.map((c) => c.header), ...table.rows.map((r) => r.map((v) => (v === null ? '' : String(v))))]
}
function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  const cell = /("(?:[^"]|"")*"|[^;\r\n]*)(;|\r\n|$)/gy
  let m: RegExpExecArray | null
  const body = text.replace(/^\uFEFF/, '').replace(/\r\n$/, '')
  while ((m = cell.exec(body))) {
    rows[rows.length - 1].push(m[1].startsWith('"') ? m[1].slice(1, -1).replace(/""/g, '"') : m[1])
    if (m[2] === '\r\n') rows.push([])
    else if (m[2] === '') break
  }
  return rows
}
function compare(grid: Grid, language: string, emptyClears = false): SheetPlan {
  const match = guessMatch(grid, 'document')
  return planSheet(grid, {
    kind: 'document', subjects: subjects(), attributes: attributes(), labels: gridLabels(), emptyClears,
    matchColumn: match.column, matchBy: match.by,
    columns: sheetColumns(grid, match.column, attributes(), 'document').filter((c) => c.categoryGuid),
    uiLanguage: language
  })
}

const EDITS: Record<string, [number, string, string][]> = {
  'pt-BR': [
    [0, 'Município', 'Goiânia'], [1, 'Município', 'Santarém'], [2, 'Renda', '2000,75'], [3, 'Data da entrevista', '25/12/2025'],
    [4, 'Região', 'Sul'], [0, 'Fumante', 'Não'], [1, 'Temas', 'educação'], [2, 'Tipo', 'individual'], [3, 'Renda', '3'],
    [4, 'Data da entrevista', '01/02/2026']
  ],
  es: [
    [0, 'Município', 'Goiânia'], [1, 'Município', 'Santarém'], [2, 'Renda', '2000,75'], [3, 'Data da entrevista', '25/12/2025'],
    [4, 'Região', 'Sul'], [0, 'Fumante', 'No'], [1, 'Temas', 'educação'], [2, 'Tipo', 'individual'], [3, 'Renda', '3'],
    [4, 'Data da entrevista', '01/02/2026']
  ],
  en: [
    [0, 'Município', 'Goiânia'], [1, 'Município', 'Santarém'], [2, 'Renda', '2000.75'], [3, 'Data da entrevista', '12/25/2025'],
    [4, 'Região', 'Sul'], [0, 'Fumante', 'No'], [1, 'Temas', 'educação'], [2, 'Tipo', 'individual'], [3, 'Renda', '3'],
    [4, 'Data da entrevista', '2026-02-01']
  ]
}

describe('the sheet, out and back', () => {
  it.each(['pt-BR', 'es', 'en'])('shows exactly the ten cells changed (%s)', async (language) => {
    await i18n.changeLanguage(language)
    put('CITY', 4, 'Not applicable')
    const rows = asWorkbook()
    expect(compare(toGrid(rows, 1, 'xlsx'), language)).toEqual({ diffs: [], unmatched: [], duplicated: [], invalid: [] })

    // An attribute may be called like a column that describes the subject: it is the later one.
    for (const [row, header, value] of EDITS[language]) rows[row + 1][rows[0].lastIndexOf(header)] = value
    const grid = toGrid(rows, 1, 'xlsx')
    const found = compare(grid, language)
    expect(found.diffs).toHaveLength(10)
    expect(found.diffs.map((d) => d.column.label).sort()).toEqual(EDITS[language].map((e) => e[1]).sort())
    // The two documents of the same name are told apart by the identifier.
    expect(found.duplicated).toEqual([])

    startUndoAfresh()
    expect(applySheet(found.diffs)).toBe(true)
    expect(compare(grid, language).diffs).toEqual([])
    expect(values(2, 'AGE')).toEqual(['2000.75'])
    expect(values(1, 'CITY')).toEqual(['Santarém'])
    useUndoStore.getState().undo()
    expect(values(1, 'CITY')).toEqual(['São José'])
    expect(useUndoStore.getState().undoStack).toHaveLength(0)
  })

  it('reads the CSV back, also after a spreadsheet rewrote it in the local way', () => {
    const rows = parseCsv(tableCsv(exported(), ';'))
    expect(compare(toGrid(rows, 1, 'csv'), 'pt-BR').diffs).toEqual([])
    const at = (header: string) => rows[0].indexOf(header)
    for (const row of rows.slice(1)) {
      row[at('Renda')] = '1500,5'
      row[at('Data da entrevista')] = '09/03/2026'
    }
    expect(compare(toGrid(rows, 1, 'csv'), 'pt-BR').diffs).toEqual([])
    rows[1][at('Renda')] = '1600,5'
    expect(compare(toGrid(rows, 1, 'csv'), 'pt-BR').diffs).toMatchObject([{ after: 1600.5 }])
  })

  it('erases with an empty cell only when asked, and leaves out what does not fit', () => {
    const rows = asWorkbook()
    rows[1][rows[0].indexOf('Município')] = ''
    rows[2][rows[0].indexOf('Renda')] = 'muito'
    const grid = toGrid(rows, 1, 'xlsx')
    expect(compare(grid, 'pt-BR')).toMatchObject({ diffs: [], invalid: [{ text: 'muito', reason: 'number' }] })
    expect(compare(grid, 'pt-BR', true).diffs).toMatchObject([{ change: { kind: 'clear' } }])
  })

  it('matches by name, lists who is not there and leaves a shared name alone', () => {
    const grid = toGrid([['Nome', 'Município'], ['João', 'Acre'], ['Entrevista', 'Acre'], ['Ninguém', 'Acre']], 1, 'csv')
    expect(compare(grid, 'pt-BR')).toMatchObject({
      diffs: [{ subject: { name: 'João' } }], unmatched: ['Ninguém'], duplicated: ['Entrevista']
    })
  })
})

describe('a large table', () => {
  it('builds 25 thousand records with ten attributes and changes one cell quickly', () => {
    const respondents = Array.from({ length: 25000 }, (_, i) => ({ id: `r${i}`, displayName: `R ${i}`, metadata: {}, answers: {} }))
    const survey = { guid: 'S', name: 'S', sourceType: 'survey', selections: [], formatData: { survey: { respondents } } } as unknown as TextSource
    const categories: TagCategory[] = Array.from({ length: 10 }, (_, i) => ({ guid: `C${i}`, name: `A${i}`, type: 'text' }))
    useDocumentStore.setState({ sources: [survey] })
    useTagStore.setState({ tags: [], categories })
    assignMany(categories.flatMap((c) => respondents.map((r, i) => (
      { ref: { kind: 'respondent' as const, sourceGuid: 'S', id: r.id }, categoryGuid: c.guid, value: `v${i % 20}` }))))

    const index = createValueIndex()
    let start = performance.now()
    const rows = respondentSubjects(survey, 'Respondente')
    const built = gridAttributes(categories, {}, index(useTagStore.getState().tags), 'respondent')
    const columns = gridColumns('respondent', built, gridLabels(), false)
    const opened = performance.now() - start
    expect(columns[3].get(rows[21])).toBe('v1')

    start = performance.now()
    const change = planCell(built[0], rows[5].key, 'outro', localeOf('pt'), gridLabels())
    applyEdits([{ ref: rows[5].ref, categoryGuid: 'C0', change: change as never }], 'edit')
    const after = gridAttributes(categories, labiiaData().attributeMeta, index(useTagStore.getState().tags), 'respondent')
    const edited = performance.now() - start
    expect(after[0].values.get(rows[5].key)).toEqual(['outro'])
    expect(after[1]).toBeDefined()
    console.log(`grid 25k x 10: opened in ${opened.toFixed(0)} ms, one cell in ${edited.toFixed(0)} ms`)
    expect(opened).toBeLessThan(5000)
    expect(edited).toBeLessThan(3000)
  }, 60000)
})

describe('dates and numbers read the same everywhere', () => {
  it('reads what the grid of this computer shows, in the region it shows it', () => {
    // English written day first (United Kingdom), Spanish with a decimal point (Mexico).
    expect(shownLocale('en-GB')).toEqual({ decimal: '.', dateOrder: 'dmy' })
    expect(shownLocale('es-MX')).toEqual({ decimal: '.', dateOrder: 'dmy' })
    expect(shownLocale('pt-BR')).toEqual({ decimal: ',', dateOrder: 'dmy' })
    expect(shownLocale('en')).toEqual({ decimal: '.', dateOrder: 'mdy' })
    expect(planCell(attribute('AGE'), key(0), '1.125', shownLocale('es-MX'), gridLabels())).toMatchObject({ values: ['1.125'] })
  })

  it('shows and opens a number with the decimal mark it is read with', () => {
    put('AGE', 0, '2,125')
    const column = gridColumns('document', attributes(), gridLabels(), false).find((c) => c.id === 'attr:AGE')!
    expect(column.get(subjects()[0])).toBe('2,125')
    expect(column.sortValue!(subjects()[0])).toBe(2.125)
    expect(plan('AGE', 0, '2,125')).toEqual({ kind: 'same' })
    expect(plan('AGE', 0, '2,126')).toMatchObject({ values: ['2.126'] })
  })

  it('orders dates written day first as dates, in the characteristics too', () => {
    const tag = (value: string) => ({ guid: value, name: value, value, memberSourceGuids: [], memberCodeGuids: [] })
    const sorted = sortTagsForCategory([tag('09/03/2026'), tag('25/01/2026'), tag('2026-02-01')], { guid: 'D', name: 'D', type: 'date' })
    expect(sorted.map((t) => t.value)).toEqual(['09/03/2026', '2026-02-01', '25/01/2026'])
  })

  it('rewrites a text attribute turned into a date, joining two writings of one day', () => {
    useTagStore.setState({ tags: [] })
    put('CITY', 0, '3/25/2026')
    put('CITY', 1, '3/9/2026')
    put('CITY', 2, '2026-03-09')
    expect(saveAttribute('CITY', { ...draftOf('CITY', 'Sim', 'Não'), type: 'date' }, 'en')).toEqual({ guid: 'CITY' })
    expect([values(0, 'CITY'), values(1, 'CITY'), values(2, 'CITY')]).toEqual([['2026-03-25'], ['2026-03-09'], ['2026-03-09']])
    expect(useTagStore.getState().tags.filter((t) => t.categoryGuid === 'CITY' && t.memberSourceGuids.length)).toHaveLength(2)
  })

  it('rewrites numbers and yes-or-no words to the stored ones when the type changes', () => {
    useTagStore.setState({ tags: [] })
    put('CITY', 0, '2,5')
    expect(saveAttribute('CITY', { ...draftOf('CITY', 'Sim', 'Não'), type: 'numeric' }, 'pt')).toEqual({ guid: 'CITY' })
    expect(values(0, 'CITY')).toEqual(['2.5'])
    put('KIND', 0, 's')
    expect(saveAttribute('KIND', { ...draftOf('KIND', 'Sim', 'Não'), type: 'yesno' }, 'pt')).toEqual({ guid: 'KIND' })
    expect(values(0, 'KIND')).toEqual(['Sim'])
    // Other words for yes and no carry the values along.
    expect(saveAttribute('KIND', { ...draftOf('KIND', 'Yes', 'No'), yes: 'Fuma', no: 'Não fuma' }, 'pt')).toEqual({ guid: 'KIND' })
    expect(values(0, 'KIND')).toEqual(['Fuma'])
  })

  it('keeps a value that itself holds ";" whole', () => {
    assignMany([{ ref: subjects()[0].ref, categoryGuid: 'THEMES', value: 'casa; rua' }])
    expect(plan('THEMES', 1, 'casa; rua')).toMatchObject({ values: ['casa; rua'] })
  })

  it('does not take for a change the zeros a spreadsheet drops from a code', () => {
    put('KIND', 0, '007')
    const rows = parseCsv(tableCsv(exported(), ';'))
    rows[1][rows[0].lastIndexOf('Tipo')] = '7'
    expect(compare(toGrid(rows, 1, 'csv'), 'pt-BR').diffs).toEqual([])
  })
})

describe('the marks of a file', () => {
  it('reads "not stated" whatever the case of the guids, and drops what it does not know', () => {
    const { data } = normalizeState({
      attributeMeta: { city: { cardinality: 'one', absent: { 'document\u0000d0': 'missing', 'respondent\u0000s\u0000r1': 'notApplicable', 'document\u0000d1': 'x' } } }
    })
    expect(data.attributeMeta.CITY.absent).toEqual({ 'document\u0000D0': 'missing', 'respondent\u0000S\u0000r1': 'notApplicable' })
  })
})
