import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AnalysisInitData } from '../../src/renderer/models/types'
import { ALL_LEXICAL_TESTS, LEXICAL_TESTS, isLexicalToolType } from '../../src/renderer/components/Lexical/lexical-catalog'
import { caseInDocumentUnits, caseUnits, documentUnits } from '../../src/renderer/components/Lexical/lexical-units'
import { groupingAttributes, groupsOfTexts, maskedGroups, placeOfGroup, subjectOfText, wordInTexts } from '../../src/renderer/labiia/lexical/text-groups'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { queryForCell } from '../../src/renderer/utils/narrow-query'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { focusGroup, institutionalRules, openProject, tag } from './fixtures/projects'

vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

const project = (): AnalysisInitData => buildAnalysisInitData('word-frequencies')
const ids = (units: { id: string }[]): string[] => units.map((u) => u.id)
const F = ['F1', 'F2']

describe('the groups of texts', () => {
  beforeEach(() => openProject(focusGroup()))

  it('are the values of the person, for a text of a person', () => {
    const data = project()
    const groups = groupsOfTexts(data, ids(caseUnits(data, F).units), 'AREA')
    expect(groups.names).toEqual(['Norte', 'Sul'])
    expect(groups.people).toBe(true)
    expect(groups.of['case:P07'].groups).toEqual(['Norte', 'Sul'])
    expect(groups.of['case:P08'].groups).toEqual(['Norte'])
  })

  it('leave out who has no value, and say how many', () => {
    const data = project()
    const units = caseUnits(data, F, { participantsOnly: true }).units
    expect(groupsOfTexts(data, ids(units), 'AGE')).toMatchObject({ names: ['20'], without: 1 })
  })

  it('count one person once, in however many documents', () => {
    const data = project()
    const groups = groupsOfTexts(data, ids(caseInDocumentUnits(data, F).units), 'AREA')
    expect(new Set(Object.values(groups.of).map((x) => x.who))).toEqual(new Set(['case:P07', 'case:P08']))
    expect(Object.keys(groups.of)).toHaveLength(3)
  })

  it('offer only attributes that split the texts', () => {
    const data = project()
    expect(groupingAttributes(data, ids(caseUnits(data, F).units)).map((c) => c.guid)).toEqual(['AREA'])
    expect(groupingAttributes(data, F)).toEqual([])
  })

  it('are the document\'s own values, or those of the case it is wholly of', () => {
    openProject(institutionalRules())
    const data = project()
    const texts = ids(documentUnits(data, ['R1', 'R2', 'R3', 'R4']).units)
    expect(groupsOfTexts(data, texts, 'LEVEL')).toMatchObject({ names: ['Municipal', 'Estadual'], people: false, of: { R1: { groups: ['Municipal'] }, R4: { groups: ['Estadual'] } } })
    const onlyCases = { ...data, tagMembers: {} }
    expect(groupsOfTexts(onlyCases, texts, 'LEVEL').of.R1.groups).toEqual(['Municipal'])
  })

  it('keep apart two values that differ in an accent', () => {
    const p = focusGroup()
    openProject({ ...p, tags: [tag('A', 'Avo', 'AREA', ['P07']), tag('B', 'Avó', 'AREA', ['P08'])] })
    const data = project()
    expect(groupsOfTexts(data, ids(caseUnits(data, F).units), 'AREA').names).toEqual(['Avo', 'Avó'])
  })

  it('stay apart when what is hidden makes two names alike', () => {
    const data = project()
    const groups = maskedGroups(groupsOfTexts(data, ids(caseUnits(data, F).units), 'AREA'), () => '[LUGAR]')
    expect(groups.names).toEqual(['[LUGAR] (1)', '[LUGAR] (2)'])
    expect(groups.of['case:P08'].groups).toEqual(['[LUGAR] (1)'])
    expect(JSON.stringify(groups)).not.toMatch(/Norte|Sul/)
  })

  it('know a row, a case, and a case in a document by the id of the text', () => {
    const data = { sources: [{ guid: 'F1' }] } as never
    expect(subjectOfText('S|row|12', data)).toEqual({ ref: { kind: 'respondent', sourceGuid: 'S', id: '12' } })
    expect(subjectOfText('case:P07', data)).toEqual({ ref: { kind: 'case', codeGuid: 'P07' } })
    expect(subjectOfText('case:P07|in|F1', data)).toEqual({ ref: { kind: 'case', codeGuid: 'P07' }, inDocument: 'F1' })
    expect(subjectOfText('X', data)).toBeNull()
  })
})

describe('from a word of a group to its passages', () => {
  it('finds it only in what that group says', () => {
    openProject(focusGroup())
    const data = project()
    const groups = groupsOfTexts(data, ids(caseUnits(data, F).units), 'AREA')
    const found = (group: string, term: string, forms: string[]): string[] => {
      const place = placeOfGroup(data, groups, group)
      const query = queryForCell({ documentFilter: {}, codeCondition: wordInTexts(term, forms, 'pt') }, place.sourceGuids, { column: place.column }, { respondentTagMembers: {}, questionTagMembers: {}, tagMembers: {} } as never, new Set())!
      const { sources, sourceContents } = useDocumentStore.getState()
      return executeQuery(query, sources, sourceContents, useCodeStore.getState().flatCodes(), []).map((r) => `${r.sourceGuid}:${r.matchedText}`)
    }
    // "escola" is in the moderator's question too, which is no group's.
    expect(found('Sul', 'escola', ['escola'])).toEqual(['F1:escola', 'F2:escola'])
    expect(found('Norte', 'perto', ['perto'])).toEqual(['F1:Perto'])
    expect(found('Sul', 'perto', ['perto'])).toEqual([])
  })
})

describe('the catalogue', () => {
  it('has the new analysis beside those whose defaults are another program\'s', () => {
    expect(ALL_LEXICAL_TESTS).toHaveLength(LEXICAL_TESTS.length + 1)
    expect(isLexicalToolType('lexical-group-vocabulary')).toBe(true)
  })
})
