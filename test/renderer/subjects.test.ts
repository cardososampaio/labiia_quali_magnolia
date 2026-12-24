import { describe, it, expect, beforeEach } from 'vitest'
import type { Code, TagCategory } from '../../src/renderer/models/types'
import { assignMany, clearValue, setValue, subjectKey, subjectsOf, tagsOf, valuesOf, type SubjectRef } from '../../src/renderer/labiia/attributes/subjects'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { editLabiia } from '../../src/renderer/labiia/state/edit'
import { labiiaData } from '../../src/renderer/labiia/state/store'
import { tagDocument } from '../../src/renderer/utils/zotero-tags'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'

// Documents, spreadsheet rows, questions and cases take attributes the same
// way, through the characteristics the project already has.

const category = (guid: string, name: string, type: TagCategory['type'] = 'text', listOptions?: string[]): TagCategory => ({ guid, name, type, ...(listOptions ? { listOptions } : {}) })
const doc: SubjectRef = { kind: 'document', sourceGuid: 'D' }
const row: SubjectRef = { kind: 'respondent', sourceGuid: 'S', id: 'r1' }
const question: SubjectRef = { kind: 'question', sourceGuid: 'S', id: 'q1' }
const ana: SubjectRef = { kind: 'case', codeGuid: 'ANA' }
const bia: SubjectRef = { kind: 'case', codeGuid: 'BIA' }
const values = (ref: SubjectRef) => Object.fromEntries(valuesOf(ref))

beforeEach(() => {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useTagStore.setState({ tags: [], categories: [category('SEXO', 'Sexo'), category('PAIS', 'País', 'list', ['Brasil'])] })
  useDocumentStore.setState({ sources: [], sourceContents: {} })
  useCodeStore.getState().setCodes([])
})

describe('values of a subject', () => {
  it('are given and taken the same way for every kind of subject', () => {
    for (const ref of [doc, row, question, ana]) {
      setValue(ref, 'SEXO', 'F')
      expect(values(ref)).toEqual({ SEXO: ['F'] })
      expect(tagsOf(ref).map((t) => t.name)).toEqual(['Sexo:F'])
    }
    // One characteristic, with the four of them.
    expect(useTagStore.getState().tags).toHaveLength(1)
    expect(subjectsOf(useTagStore.getState().tags[0].guid)).toEqual([doc, row, question, ana])
    clearValue(row, 'SEXO')
    expect(values(row)).toEqual({})
    expect(values(ana)).toEqual({ SEXO: ['F'] })
    expect(useProjectStore.getState().isDirty).toBe(true)
  })

  it('are the same value when only capitals or spaces differ, as when the file is opened', () => {
    setValue(doc, 'PAIS', 'Brasil')
    setValue(ana, 'PAIS', ' brasil ')
    setValue(bia, 'PAIS', 'Perú')
    expect(useTagStore.getState().tags.map((t) => t.value)).toEqual(['Brasil', 'Perú'])
    expect(useTagStore.getState().categories.find((c) => c.guid === 'PAIS')!.listOptions).toEqual(['Brasil', 'Perú'])
  })

  it('are replaced in an attribute that takes one value, and add up in the others', () => {
    setValue(ana, 'SEXO', 'F')
    setValue(ana, 'SEXO', 'M')
    expect(values(ana)).toEqual({ SEXO: ['F', 'M'] })
    editLabiia(() => ({ attributeMeta: { SEXO: { cardinality: 'one' } } }))
    setValue(ana, 'SEXO', 'X')
    expect(values(ana)).toEqual({ SEXO: ['X'] })
    // Within one import, the last row for the same subject counts.
    assignMany(['F', 'M', 'F'].map((value) => ({ ref: ana, categoryGuid: 'SEXO', value })))
    expect(values(ana)).toEqual({ SEXO: ['F'] })
  })

  it('leave the project alone when nothing changes', () => {
    setValue(doc, 'SEXO', 'F')
    const { tags } = useTagStore.getState()
    useProjectStore.getState().markClean()
    setValue(doc, 'SEXO', 'f')
    setValue(doc, 'SEXO', '  ')
    setValue(doc, 'UNKNOWN', 'x')
    clearValue(row, 'SEXO')
    expect(useTagStore.getState().tags).toBe(tags)
    expect(useProjectStore.getState().isDirty).toBe(false)
  })

  it('make the same characteristics as importing them from Zotero', () => {
    const simplify = () => {
      const { tags, categories } = useTagStore.getState()
      return { tags: tags.map(({ guid: _g, categoryGuid: _c, ...t }) => t), categories: categories.map(({ guid: _g, ...c }) => c) }
    }
    const start = useTagStore.getState()
    tagDocument('D', [{ label: 'Sexo', type: 'text', values: ['F'] }, { label: 'País', type: 'list', values: ['Chile', 'brasil'] }] as never)
    const zotero = simplify()
    useTagStore.setState({ tags: start.tags, categories: start.categories })
    assignMany([['SEXO', 'F'], ['PAIS', 'Chile'], ['PAIS', 'brasil']].map(([categoryGuid, value]) => ({ ref: doc, categoryGuid, value })))
    expect(simplify()).toEqual(zotero)
  })

  it('of 25 thousand rows are given in one change', () => {
    let changes = 0
    const stop = useTagStore.subscribe(() => { changes++ })
    const rows = Array.from({ length: 25_000 }, (_, i): SubjectRef => ({ kind: 'respondent', sourceGuid: 'S', id: `r${i}` }))
    const start = performance.now()
    assignMany(rows.map((ref, i) => ({ ref, categoryGuid: 'SEXO', value: i % 2 ? 'F' : 'M' })))
    expect(performance.now() - start).toBeLessThan(3000)
    stop()
    expect(changes).toBe(1)
    expect(useTagStore.getState().tags.map((t) => t.memberSurveyRespondents!.length)).toEqual([12_500, 12_500])
  })
})

describe('when a code goes', () => {
  const code = (guid: string, children: Code[] = []): Code => ({ guid, name: guid, isCodable: true, children }) as Code
  const coded = (guid: string, ...codes: string[]) => ({ guid, startPosition: 0, endPosition: 3, codings: codes.map((codeGuid) => ({ guid: `${guid}${codeGuid}`, codeGuid })) })
  const info = (codeGuid: string, alias: string) => ({ codeGuid, role: 'participant' as const, aliases: [alias], wholeSourceGuids: [alias] })

  beforeEach(() => {
    useCodeStore.getState().setCodes([code('X'), code('Y', [code('Y1')]), code(SYSTEM_ROOT_GUID.cases, [code('ANA'), code('BIA')])])
    useDocumentStore.setState({ sources: [{ guid: 'D', name: 'D', selections: [coded('s1', 'ANA'), coded('s2', 'ANA', 'X'), coded('s3', 'BIA')] }] as never })
    assignMany([
      { ref: ana, categoryGuid: 'SEXO', value: 'F' }, { ref: bia, categoryGuid: 'SEXO', value: 'M' },
      { ref: ana, categoryGuid: 'PAIS', value: 'Brasil' }
    ])
    const end = (guid: string) => ({ kind: 'code' as const, guid })
    editLabiia(() => ({
      attributeMeta: { SEXO: { cardinality: 'one' } },
      cases: { ANA: info('ANA', 'Ana'), BIA: info('BIA', 'Bia') },
      redaction: { sensitiveCodeGuids: ['Y1'], terms: [] },
      links: [
        { guid: 'L1', typeGuid: 'T', from: end('X'), to: end('Y1'), createdAt: '' },
        { guid: 'L2', typeGuid: 'T', from: end('X'), to: end('Y'), createdAt: '' }
      ],
      records: [{ guid: 'R', typeGuid: 'T', about: ana as { kind: 'case'; codeGuid: string }, values: {}, evidence: [], createdAt: '', origin: 'manual' }]
    }))
  })

  it('deleting it takes off everything that pointed at it, subcodes included', () => {
    useCodeStore.getState().removeCode('Y')
    expect(labiiaData().links).toEqual([])
    expect(labiiaData().redaction.sensitiveCodeGuids).toEqual([])

    useCodeStore.getState().removeCode('ANA')
    expect(Object.keys(labiiaData().cases)).toEqual(['BIA'])
    expect(values(ana)).toEqual({})
    // The record stays, about no one; Ana's passages are no longer coded, X's are.
    expect(labiiaData().records).toEqual([expect.not.objectContaining({ about: expect.anything() })])
    expect(useDocumentStore.getState().sources[0].selections.map((s) => [s.guid, s.codings.map((c) => c.codeGuid)])).toEqual([['s2', ['X']], ['s3', ['BIA']]])
  })

  it('merging it passes them on, and the receiving case keeps what it already says of itself', () => {
    useCodeStore.getState().mergeIntoCode('ANA', 'BIA')
    expect(labiiaData().cases).toEqual({ BIA: { codeGuid: 'BIA', role: 'participant', aliases: ['Bia', 'Ana'], wholeSourceGuids: ['Bia', 'Ana'] } })
    expect(values(bia)).toEqual({ SEXO: ['M'], PAIS: ['Brasil'] })
    expect(values(ana)).toEqual({})
    expect(labiiaData().records[0].about).toEqual(bia)

    useCodeStore.getState().mergeIntoCode('Y1', 'Y')
    expect(labiiaData().redaction.sensitiveCodeGuids).toEqual(['Y'])
    // The same relation twice becomes one.
    expect(labiiaData().links.map((l) => l.guid)).toEqual(['L2'])
  })
})

it('the reason a case has no value follows the case', () => {
  const code = (guid: string, children: Code[] = []): Code => ({ guid, name: guid, isCodable: true, children }) as Code
  useCodeStore.getState().setCodes([code(SYSTEM_ROOT_GUID.cases, [code('ANA'), code('BIA'), code('CAIO')])])
  const caio: SubjectRef = { kind: 'case', codeGuid: 'CAIO' }
  editLabiia(() => ({ attributeMeta: {
    RENDA: { cardinality: 'one', absent: { [subjectKey(ana)]: 'missing', [subjectKey(doc)]: 'missing' } },
    ESCOLA: { cardinality: 'one', absent: { [subjectKey(ana)]: 'missing', [subjectKey(bia)]: 'notApplicable', [subjectKey(caio)]: 'missing' } }
  } }))
  useCodeStore.getState().mergeIntoCode('ANA', 'BIA')
  useCodeStore.getState().removeCode('CAIO')
  expect(labiiaData().attributeMeta.RENDA.absent).toEqual({ [subjectKey(bia)]: 'missing', [subjectKey(doc)]: 'missing' })
  expect(labiiaData().attributeMeta.ESCOLA.absent).toEqual({ [subjectKey(bia)]: 'notApplicable' })
})

it('no two subjects share a key', () => {
  const refs: SubjectRef[] = [doc, row, question, ana, { kind: 'respondent', sourceGuid: 'S', id: 'q1' }, { kind: 'case', codeGuid: 'D' }]
  expect(new Set(refs.map(subjectKey)).size).toBe(refs.length)
})
