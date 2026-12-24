import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { SurveyData, SurveyFormatData, TagCategory } from '../../src/renderer/models/types'
import {
  applyPlan,
  detectPreset,
  headerCountOf,
  profileColumns,
  toGrid,
  type ColumnPlan,
  type Grid,
  type ImportPlan,
  type Preset,
  type RowTarget,
  keptCells
} from '../../src/renderer/labiia/tabular-import/model'
import { detectDateOrder, detectDecimal, localeOf, parseDate, booleanSpellings } from '../../src/renderer/labiia/tabular-import/values'
import { commitImport } from '../../src/renderer/labiia/tabular-import/commit'
import { turnQuestionIntoAttribute } from '../../src/renderer/labiia/tabular-import/closed-question'
import { assignMany, valuesOf } from '../../src/renderer/labiia/attributes/subjects'
import { labiiaData, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { parseSurveyGrid } from '../../src/renderer/utils/survey/survey-parser'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

// A spreadsheet becomes a survey table or one document per row, with real
// characteristics either way; what the old survey import did still works.

beforeEach(() => {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useTagStore.setState({ tags: [], categories: [] })
  useDocumentStore.setState({ sources: [], sourceContents: {}, folders: [], sourceFolder: {} })
  useCodeStore.getState().setCodes([])
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
  useProjectStore.setState({ checkoutMarker: null })
})

const grid = (rows: string[][], headers = 1, origin: Grid['origin'] = 'csv'): Grid => toGrid(rows, headers, origin)

function planFor(g: Grid, target: RowTarget, language = 'pt', preset?: Preset, over: Partial<ImportPlan> = {}): ImportPlan {
  return { target, name: 'Dados', columns: profileColumns(g, language, preset), locale: localeOf(language), duplicates: 'add', ...over }
}

const roles = (columns: ColumnPlan[]) => columns.map((c) => c.role)
const byName = (name: string): TagCategory => useTagStore.getState().categories.find((c) => c.name === name)!
const sourceValues = (sourceGuid: string) => Object.fromEntries(
  [...valuesOf({ kind: 'document', sourceGuid })].map(([g, v]) => [useTagStore.getState().categories.find((c) => c.guid === g)!.name, v]))

describe('numbers, dates and yes/no in three languages', () => {
  it('tells the decimal separator from the values, and from the language when they allow both', () => {
    expect(detectDecimal(['3,14', '10'], '.')).toBe(',')
    expect(detectDecimal(['3.14', '10'], ',')).toBe('.')
    expect(detectDecimal(['1.234,5'], '.')).toBe(',')
    expect(detectDecimal(['1,234'], localeOf('pt-BR').decimal)).toBe(',')
    expect(detectDecimal(['1,234'], localeOf('en').decimal)).toBe('.')
  })

  it('reads day first in Portuguese and Spanish, month first in English, ISO always, and asks when both fit', () => {
    for (const language of ['pt-BR', 'es']) expect(localeOf(language).dateOrder).toBe('dmy')
    expect(localeOf('en').dateOrder).toBe('mdy')
    expect(parseDate('03/04/2026', 'dmy')).toBe('2026-04-03')
    expect(parseDate('03/04/2026', 'mdy')).toBe('2026-03-04')
    expect(parseDate('2026-03-09 14:05', 'mdy')).toBe('2026-03-09')
    expect(parseDate('01/23/2024 10:00:00 AM', 'mdy')).toBe('2024-01-23')
    expect(parseDate('31/02/2026', 'dmy')).toBeUndefined()
    expect(detectDateOrder(['03/04/2026', '25/04/2026'], 'mdy')).toEqual({ order: 'dmy', ambiguous: false })
    expect(detectDateOrder(['03/04/2026', '05/06/2026'], 'mdy')).toEqual({ order: 'mdy', ambiguous: true })
  })

  it('knows yes and no however they are written, but not a column of counts', () => {
    expect(booleanSpellings(['Sim', 'sim', 'Não', 'S', 'Sim'])).toEqual({ yes: 'Sim', no: 'Não' })
    expect(booleanSpellings(['Sí', 'No'])).toEqual({ yes: 'Sí', no: 'No' })
    expect(booleanSpellings(['true', 'false'])).toEqual({ yes: 'true', no: 'false' })
    expect(booleanSpellings(['1', '1', '1'])).toBeUndefined()
    expect(booleanSpellings(['Sim', 'Talvez'])).toBeUndefined()
  })
})

const DATABASE = [
  ['ID', 'Título', 'Resumo', 'Veículo', 'Ano', 'Publicado em', 'Nota', 'Online'],
  ['A1', 'Saúde', 'O posto de saúde fica longe e demora muito para atender.', 'Folha', '2019', '13/02/2019', '3,5', 'Sim'],
  ['A2', 'Escola', 'A escola fechou e agora as crianças estudam longe de casa.', 'Globo', '2020', '01/03/2020', '4', 'Não'],
  ['A3', 'Ônibus', 'O transporte é caro e passa poucas vezes durante o dia todo.', 'Folha', '2020', '05/04/2020', '2,25', 'Sim']
]

describe('guessing the columns of a table', () => {
  it('finds identifier, name, text, list, number, date and yes/no', () => {
    const columns = profileColumns(grid(DATABASE), 'pt')
    expect(roles(columns)).toEqual(['id', 'name', 'text', 'attribute', 'attribute', 'attribute', 'attribute', 'attribute'])
    expect(columns.slice(3).map((c) => c.attributeType)).toEqual(['text', 'numeric', 'date', 'numeric', 'list'])
    expect(columns[5].dateOrder).toBe('dmy')
    expect(columns[6].decimal).toBe(',')
    expect(columns[7].boolean).toBe(true)
  })

  it('leaves the date order open when the dates read both ways', () => {
    const column = profileColumns(grid([['quando'], ['01/02/2026'], ['03/04/2026']]), 'es')[0]
    expect(column).toMatchObject({ attributeType: 'date', ambiguousDate: true })
    expect(column.dateOrder).toBeUndefined()
  })

  it('does not propose thousands of characteristics for a value per row', () => {
    const rows = [['protocolo interno', 'sexo'], ...Array.from({ length: 60 }, (_, i) => [`x-${i}`, i % 2 ? 'F' : 'M'])]
    expect(roles(profileColumns(grid(rows), 'pt'))).toEqual(['id', 'attribute'])
  })

  it('reads an IRaMuTeQ corpus as one text column and attributes', () => {
    const g = toGrid([['sexo', 'texto'], ['f', 'oi'], ['m', 'olá']], 1, 'iramuteq', 1)
    expect(roles(profileColumns(g, 'pt'))).toEqual(['attribute', 'text'])
  })
})

/** A survey without its ids, which are new at every reading. */
function shape(survey: SurveyData) {
  const at = new Map(survey.columns.map((c) => [c.id, c.index]))
  const question = new Map(survey.questions.map((q) => [q.id, q.text]))
  return {
    columns: survey.columns.map(({ id: _id, ...c }) => c),
    questions: survey.questions.map(({ id: _id, columns, ...q }) => ({ ...q, columns: columns.map((c) => [at.get(c.columnId), c.optionLabel]) })),
    metadata: survey.metadataColumnIds.map((id) => at.get(id)),
    respondents: survey.respondents.map((r) => ({
      displayName: r.displayName,
      rawRespondentId: r.rawRespondentId,
      metadata: Object.entries(r.metadata).map(([id, v]) => [at.get(id), v]),
      answers: Object.entries(r.answers).map(([id, v]) => [question.get(id), v])
    }))
  }
}

const MONKEY = [
  ['RespondentID', 'CollectorID', 'First Name', 'Last Name', 'Você gosta?<br>', 'Quais redes?', '', 'Por quê?', 'Idade'],
  ['', '', '', '', 'Response', 'Instagram', 'Facebook', 'Open-Ended Response', 'Response'],
  ['5165390675', '9', 'Ana', 'Lima', 'Sim', 'Instagram', 'Facebook', 'Porque é <b>bom</b>, muito bom', '31'],
  ['5165390676', '9', '', '', 'Não', '', 'Facebook', '', '1200'],
  ['5165390677', '9', '', '', 'Sim', '', '', 'Não sei dizer ao certo agora', '']
]

const FORMS = [
  ['ID', 'Start time', 'Completion time', 'Email', 'Name', 'Como avalia o serviço?', 'Comente', 'Nota', ''],
  ['1', '3/9/26 10:00', '3/9/26 10:05', 'a@x.org', 'Ana', 'Bom', 'O atendimento foi rápido e a equipe muito atenciosa.', '8', ''],
  ['2', '3/9/26 11:00', '3/9/26 11:05', 'b@x.org', 'Bia', 'Ruim', 'Esperei três horas e ninguém me deu informação alguma.', '2', ''],
  ['3', '3/9/26 12:00', '3/9/26 12:05', 'c@x.org', 'Caio', 'Bom', '', '10', '']
]

describe('a survey file gives the same survey as before', () => {
  for (const [preset, rows] of [['surveymonkey', MONKEY], ['microsoft-forms', FORMS]] as const) {
    it(preset, () => {
      expect(detectPreset(rows)).toBe(preset)
      const g = grid(rows.map((r) => [...r]), headerCountOf(preset))
      for (const language of ['pt', 'en']) {
        const outcome = applyPlan(g, planFor(g, 'records', language, preset))
        const before = parseSurveyGrid(rows.map((r) => [...r]), 'Dados', preset)
        // The old dialog, confirmed as it opened, left out the empty columns.
        const expected = { ...before, columns: before.columns.filter((c) => c.type !== 'skip') }
        expect(shape(outcome.survey!)).toEqual(shape(expected))
        expect(outcome.attributes).toEqual([])
      }
    })
  }

  it('keeps every column a question when the file is a questionnaire from elsewhere', () => {
    const rows = [['Q1', 'Q2'], ['Sim', '3'], ['Não', '4']]
    const g = grid(rows)
    const outcome = applyPlan(g, planFor(g, 'records', 'pt', 'generic'))
    expect(shape(outcome.survey!)).toEqual(shape(parseSurveyGrid(rows, 'Dados', 'generic')))
  })

  it('stores a decimal comma as a point in numeric questions', () => {
    const g = grid([['peso'], ['3,14'], ['1.234,5']])
    const plan = planFor(g, 'records')
    plan.columns = [{ index: 0, role: 'closed', surveyType: 'numeric', decimal: ',' }]
    const survey = applyPlan(g, plan).survey!
    expect(survey.respondents.map((r) => Object.values(r.answers)[0])).toEqual(['3.14', '1234.5'])
  })
})

describe('a table as records with characteristics', () => {
  it('makes real characteristics, keeps the choice for the lexical analyses and is one Undo step', () => {
    vi.useFakeTimers()
    startUndoAfresh()
    const g = grid(DATABASE)
    const plan = planFor(g, 'records')
    const outcome = applyPlan(g, plan)
    const done = commitImport(outcome, plan, { lexicalUnit: 'row', csv: 'x' })!
    vi.advanceTimersByTime(1000)

    const source = useDocumentStore.getState().sources[0]
    expect(source.sourceType).toBe('survey')
    const survey = (source.formatData as SurveyFormatData).survey
    expect(survey.respondents.map((r) => [r.displayName, r.rawRespondentId])).toEqual([['Saúde', 'A1'], ['Escola', 'A2'], ['Ônibus', 'A3']])
    expect(survey.questions.map((q) => [q.text, q.type])).toEqual([['Resumo', 'open-ended']])
    const first = valuesOf({ kind: 'respondent', sourceGuid: done.sourceGuids[0], id: survey.respondents[0].id })
    expect(first.get(byName('Publicado em').guid)).toEqual(['2019-02-13'])
    expect(first.get(byName('Nota').guid)).toEqual(['3.5'])
    expect(first.get(byName('Online').guid)).toEqual(['Sim'])
    expect(labiiaData().attributeMeta[byName('Online').guid]).toEqual({ cardinality: 'one', display: 'boolean', trueOption: 'Sim' })
    expect(labiiaData().tables[source.guid]).toEqual({ lexicalUnit: 'row' })
    expect(useLabiiaState.getState().events.map((e) => [e.scope, e.action])).toEqual([['import', 'table']])

    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    useUndoStore.getState().undo()
    expect(useDocumentStore.getState().sources).toEqual([])
    expect(useTagStore.getState().tags).toEqual([])
    expect(useTagStore.getState().categories).toEqual([])
    expect(labiiaData().tables).toEqual({})
    vi.useRealTimers()
  })

  it('uses an attribute the project already has, found by name', () => {
    useTagStore.setState({ tags: [], categories: [{ guid: 'V', name: 'veículo', type: 'list', listOptions: ['Folha'] }] })
    const g = grid(DATABASE)
    const plan = planFor(g, 'records')
    commitImport(applyPlan(g, plan, { categories: useTagStore.getState().categories }), plan, { csv: '' })
    expect(useTagStore.getState().categories.filter((c) => c.name.toLowerCase() === 'veículo')).toHaveLength(1)
    expect(useTagStore.getState().categories.find((c) => c.guid === 'V')!.listOptions).toEqual(['Folha', 'Globo'])
  })

  it('skips, replaces or adds rows with a repeated identifier', () => {
    const g = grid([['id', 'fala'], ['1', 'a'], ['2', 'b'], ['1', 'c']])
    const texts = (duplicates: ImportPlan['duplicates']) => {
      const plan = planFor(g, 'records', 'pt', 'table', { duplicates })
      plan.columns = [{ index: 0, role: 'id' }, { index: 1, role: 'text' }]
      const out = applyPlan(g, plan)
      expect(out.counts.duplicates).toBe(1)
      return out.survey!.respondents.map((r) => Object.values(r.answers)[0])
    }
    expect(texts('skip')).toEqual(['a', 'b'])
    expect(texts('replace')).toEqual(['b', 'c'])
    expect(texts('add')).toEqual(['a', 'b', 'c'])
  })

  it('adds rows to a survey already there, never moving coded answers', () => {
    const load = (rows: string[][], over: Partial<ImportPlan> = {}, appendTo?: string) => {
      const g = grid(rows)
      const plan = planFor(g, 'records', 'pt', 'table', over)
      plan.columns = [{ index: 0, role: 'id' }, { index: 1, role: 'text' }, { index: 2, role: 'attribute', attributeName: 'Grupo', attributeType: 'list' },
        { index: 3, role: 'attribute', attributeName: 'Redes', attributeType: 'list', cardinality: 'many', splitOn: ';' }]
      return commitImport(applyPlan(g, plan), plan, { csv: '', appendTo })!
    }
    const [guid] = load([['id', 'fala', 'grupo', 'redes'], ['1', 'um', 'A', 'X'], ['2', 'dois', 'A', 'X; Y']]).sourceGuids
    const survey = () => (useDocumentStore.getState().sources[0].formatData as SurveyFormatData).survey
    const [first, second] = survey().respondents
    const question = survey().questions[0].id
    useDocumentStore.getState().addSelection(guid, 0, 2, 's', undefined, { respondentId: first.id, questionId: question })
    useDocumentStore.setState((s) => ({
      sources: s.sources.map((x) => ({ ...x, selections: x.selections.map((sel) => ({ ...sel, codings: [{ guid: 'c', codeGuid: 'k' }] })) }))
    }))

    const done = load([['id', 'fala', 'grupo', 'redes'], ['1', 'mudou', 'B', 'Z'], ['2', 'DOIS', 'B', 'Y; Z'], ['3', 'três', 'B', '']], { duplicates: 'replace' }, guid)
    expect(done.appended).toMatchObject({ added: 1, replaced: 1, keptCoded: 1, skipped: 0 })
    expect(useDocumentStore.getState().sources).toHaveLength(1)
    expect(survey().questions).toHaveLength(1)
    expect(survey().respondents.map((r) => r.answers[question])).toEqual(['um', 'DOIS', 'três'])
    expect(survey().respondents[1].id).toBe(second.id)
    const group = (id: string) => valuesOf({ kind: 'respondent', sourceGuid: guid, id }).get(byName('Grupo').guid)
    expect([group(first.id), group(second.id)]).toEqual([['A'], ['B']])
    expect(valuesOf({ kind: 'respondent', sourceGuid: guid, id: second.id }).get(byName('Redes').guid)?.sort()).toEqual(['Y', 'Z'])
  })

  it('refuses a project someone else has checked out', () => {
    useProjectStore.setState({ checkoutMarker: { userName: 'Outra pessoa', checkedOutAt: '' } as never })
    const g = grid(DATABASE)
    const plan = planFor(g, 'records')
    expect(commitImport(applyPlan(g, plan), plan, { csv: '' })).toBeNull()
    expect(useDocumentStore.getState().sources).toEqual([])
  })
})

describe('a table as one document per row', () => {
  it('names them, sections several texts, and puts them in a folder with their characteristics', () => {
    vi.useFakeTimers()
    useDocumentStore.getState().addSource('Ana', 'já estava')
    startUndoAfresh()
    const g = grid([
      ['nome', 'O que houve?', 'E depois?', 'id', 'cidade'],
      ['Ana', 'Caiu a ponte.', 'Fizeram outra.', '7', 'Acará'],
      ['Ana', 'Nada.', '', '8', 'Belém'],
      ['Rui', '', '', '9', 'Belém']
    ])
    const plan = planFor(g, 'documents')
    plan.columns = [
      { index: 0, role: 'name' }, { index: 1, role: 'text' }, { index: 2, role: 'text' },
      { index: 3, role: 'id' }, { index: 4, role: 'closed', attributeType: 'list' }
    ]
    const outcome = applyPlan(g, plan, { documentNames: ['Ana'] })
    expect(outcome.counts).toEqual({ rows: 3, items: 2, duplicates: 0, withoutText: 1 })
    const done = commitImport(outcome, plan, { csv: '' })!

    const ds = useDocumentStore.getState()
    const made = done.sourceGuids.map((guid) => ds.sources.find((s) => s.guid === guid)!)
    expect(made.map((s) => s.name)).toEqual(['Ana (2)', 'Ana (3)'])
    expect(ds.folders.map((f) => f.name)).toEqual(['Dados'])
    expect(made.every((s) => ds.sourceFolder[s.guid] === ds.folders[0].guid)).toBe(true)
    expect(ds.sourceContents[made[0].guid]).toBe('O que houve?\nCaiu a ponte.\n\nE depois?\nFizeram outra.')
    expect(ds.sourceContents[made[1].guid]).toBe('O que houve?\nNada.')
    expect(sourceValues(made[0].guid)).toEqual({ ID: ['7'], cidade: ['Acará'] })

    // One Undo step takes documents, folder and characteristics away.
    vi.advanceTimersByTime(1000)
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    useUndoStore.getState().undo()
    expect(useDocumentStore.getState().sources.map((x) => x.name)).toEqual(['Ana'])
    expect(useDocumentStore.getState().folders).toEqual([])
    expect(useTagStore.getState().tags).toEqual([])
    vi.useRealTimers()
  })
})

describe('turning a closed question into an attribute', () => {
  it('gives every respondent the answers, several for multiple choice, in one Undo step', () => {
    const g = grid(MONKEY.map((r) => [...r]), 2)
    const plan = planFor(g, 'records', 'pt', 'surveymonkey')
    const [guid] = commitImport(applyPlan(g, plan), plan, { csv: '' })!.sourceGuids
    const survey = (useDocumentStore.getState().sources[0].formatData as SurveyFormatData).survey
    vi.useFakeTimers()
    startUndoAfresh()

    const networks = survey.questions.find((q) => q.text === 'Quais redes?')!
    expect(turnQuestionIntoAttribute(guid, networks.id)).toEqual({ attributeName: 'Quais redes?', respondents: 2, values: 3 })
    vi.advanceTimersByTime(1000)
    const attribute = byName('Quais redes?')
    expect(labiiaData().attributeMeta[attribute.guid].cardinality).toBe('many')
    expect(valuesOf({ kind: 'respondent', sourceGuid: guid, id: survey.respondents[0].id }).get(attribute.guid)).toEqual(['Instagram', 'Facebook'])
    // The question stays in the survey.
    expect((useDocumentStore.getState().sources[0].formatData as SurveyFormatData).survey.questions).toHaveLength(survey.questions.length)

    const open = survey.questions.find((q) => q.type === 'open-ended')!
    expect(turnQuestionIntoAttribute(guid, open.id)).toBeNull()

    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    useUndoStore.getState().undo()
    expect(useTagStore.getState().tags).toEqual([])
    vi.useRealTimers()
  })
})

describe('what must not change on the way in', () => {
  const survey = (at = 0) => (useDocumentStore.getState().sources[at].formatData as SurveyFormatData).survey

  it('keeps codes with leading zeros as text, even in a column of small numbers', () => {
    const rows = [['matrícula'], ...Array.from({ length: 40 }, (_, i) => [i === 7 ? '00123' : String(1000 + i)])]
    expect(profileColumns(grid(rows), 'pt')[0].attributeType).not.toBe('numeric')
    expect(profileColumns(grid([['tel'], ['+5511999998888']]), 'pt')[0].attributeType).not.toBe('numeric')
  })

  it('keeps what is written between angle brackets when it is not HTML', () => {
    const g = grid([['id', 'renda'], ['<sem id>', '<Não informado>'], ['2', 'a<br>b']])
    const plan = planFor(g, 'records')
    plan.columns = [{ index: 0, role: 'id' }, { index: 1, role: 'attribute', attributeName: 'Renda', attributeType: 'text' }]
    const out = applyPlan(g, plan)
    expect(out.survey!.respondents[0].rawRespondentId).toBe('<sem id>')
    expect(out.assignments.map((a) => a.value)).toEqual(['<Não informado>', 'a b'])
  })

  it('stores a decimal comma as a point in a question turned numeric by hand, but leaves a workbook point alone', () => {
    const read = (origin: Grid['origin'], value: string) => {
      const g = grid([['peso'], [value]], 1, origin)
      const plan = planFor(g, 'records')
      plan.columns = [{ index: 0, role: 'closed', surveyType: 'numeric' }]
      return Object.values(applyPlan(g, plan).survey!.respondents[0].answers)[0]
    }
    expect(read('csv', '3,14')).toBe('3.14')
    expect(read('xlsx', '1.234')).toBe('1.234')
    const g = grid([['peso'], ['1.234']], 1, 'xlsx')
    const plan = planFor(g, 'records')
    plan.columns = [{ index: 0, role: 'attribute', attributeName: 'Peso', attributeType: 'numeric' }]
    expect(applyPlan(g, plan).assignments[0].value).toBe('1.234')
  })

  it('never imports a question marked closed as open-ended', () => {
    const g = grid([['q'], ['sim']])
    const plan = planFor(g, 'records')
    plan.columns = [{ index: 0, role: 'closed', surveyType: 'open-ended' }]
    expect(applyPlan(g, plan).survey!.questions[0].type).toBe('single-choice')
  })

  it('keeps nothing of an ignored column, not even in the copy of the sheet', () => {
    const g = grid([['id', 'CPF', 'fala'], ['1', '111.222.333-44', 'um'], ['2', '555.666.777-88', 'dois']])
    const plan = planFor(g, 'records', 'pt', 'table')
    plan.columns = [{ index: 0, role: 'id' }, { index: 1, role: 'ignore' }, { index: 2, role: 'text' }]
    expect(keptCells(g, plan)).toEqual([['id', 'fala'], ['1', 'um'], ['2', 'dois']])
    commitImport(applyPlan(g, plan), plan, { csv: '' })
    expect(JSON.stringify([useDocumentStore.getState().sources, useTagStore.getState()])).not.toContain('111.222')
  })

  it('makes no record of a blank line between rows', () => {
    const g = grid([['id', 'fala'], ['1', 'um'], ['', ''], ['2', 'dois']])
    const plan = planFor(g, 'records', 'pt', 'table')
    plan.columns = [{ index: 0, role: 'id' }, { index: 1, role: 'text' }]
    const out = applyPlan(g, plan)
    expect(out.survey!.respondents.map((r) => r.rawRespondentId)).toEqual(['1', '2'])
    expect(out.counts).toMatchObject({ rows: 2, items: 2 })
  })

  const append = (rows: string[][], columns: ColumnPlan[], duplicates: ImportPlan['duplicates'], appendTo?: string) => {
    const g = grid(rows)
    const plan = planFor(g, 'records', 'pt', 'table', { duplicates })
    plan.columns = columns
    return commitImport(applyPlan(g, plan), plan, { csv: '', appendTo })!
  }

  it('keeps both answers of two columns with the same header when rows are added', () => {
    const columns: ColumnPlan[] = [{ index: 0, role: 'text' }, { index: 1, role: 'text' }]
    const [guid] = append([['Comente', 'Comente'], ['a', 'b']], columns, 'add').sourceGuids
    append([['Comente', 'Comente'], ['c', 'd']], columns, 'add', guid)
    const s = survey()
    expect(s.questions).toHaveLength(2)
    expect(s.respondents.map((r) => s.questions.map((q) => r.answers[q.id]))).toEqual([['a', 'b'], ['c', 'd']])
  })

  it('finds the people already there by an ID column that is only record data, and keeps their names', () => {
    const columns: ColumnPlan[] = [{ index: 0, role: 'metadata' }, { index: 1, role: 'name' }, { index: 2, role: 'text' }]
    const [guid] = append([['ID', 'quem', 'fala'], ['1', 'Ana', 'um']], columns, 'add').sourceGuids
    const again = append([['ID', 'quem', 'fala'], ['1', 'Ana', 'um']], columns, 'skip', guid)
    expect(again.appended).toMatchObject({ added: 0, skipped: 1 })
    const noName: ColumnPlan[] = [{ index: 0, role: 'metadata' }, { index: 1, role: 'text' }]
    const replaced = append([['ID', 'fala'], ['1', 'novo']], noName, 'replace', guid)
    expect(replaced.appended).toMatchObject({ added: 0, replaced: 1 })
    expect(survey().respondents.map((r) => r.displayName)).toEqual(['Ana'])
  })

  it('finds them too when the identifier was a plain question in the table already there', () => {
    const g = grid([['matrícula', 'fala'], ['7', 'um']])
    const first = planFor(g, 'records', 'pt', 'table')
    first.columns = [{ index: 0, role: 'closed' }, { index: 1, role: 'text' }]
    const [guid] = commitImport(applyPlan(g, first), first, { csv: '' })!.sourceGuids
    const done = append([['matrícula', 'fala'], ['7', 'um']], [{ index: 0, role: 'id' }, { index: 1, role: 'text' }], 'skip', guid)
    expect(done.appended).toMatchObject({ added: 0, skipped: 1 })
  })
})

describe.runIf(process.env.TABULAR_BENCH)('25 thousand rows', () => {
  it('times the profile, the assembly and the writing into the project', () => {
    const rows = [['id', 'resposta', 'sexo', 'idade', 'cidade', 'data', 'nota']]
    for (let i = 0; i < 25_000; i++) {
      rows.push([String(i), `Resposta ${i}: o atendimento no posto demora muito, e o remédio falta; a equipe é boa.`,
        i % 2 ? 'F' : 'M', String(18 + (i % 60)), `Cidade ${i % 200}`, `${String(1 + (i % 28)).padStart(2, '0')}/03/2026`, `${i % 10},5`])
    }
    const time = <T>(label: string, run: () => T): T => {
      const start = performance.now()
      const out = run()
      console.log(`${label}: ${Math.round(performance.now() - start)} ms`)
      return out
    }
    for (const target of ['records', 'documents'] as const) {
      useTagStore.setState({ tags: [], categories: [] })
      useDocumentStore.setState({ sources: [], sourceContents: {}, folders: [], sourceFolder: {} })
      const g = time(`${target} grid`, () => grid(rows))
      const plan = time(`${target} profile`, () => planFor(g, target))
      const outcome = time(`${target} applyPlan`, () => applyPlan(g, plan))
      time(`${target} commit (store)`, () => commitImport(outcome, plan, { csv: 'x', lexicalUnit: 'row' }))
      expect(outcome.counts.items).toBe(25_000)
    }
  }, 600_000)
})
