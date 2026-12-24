import { describe, it, expect } from 'vitest'
import type { Code, QDASet, QueryResult, TextSource } from '../../src/renderer/models/types'
import { rowsFromQueryResults, type TableContext } from '../../src/renderer/labiia/tables/segment-rows'
import { attributeColumns, clockTime, isConcordance, kwicColumns, segmentColumns, sideWords } from '../../src/renderer/labiia/tables/segment-columns'
import { applyGridState } from '../../src/renderer/labiia/tables/grid-model'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { anyCodeRow } from '../../src/renderer/labiia/any-code-frequency'
import type { AnalysisInitData } from '../../src/renderer/models/types'

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, children, isCodable: true, color: '#111' })
const CASES = code(SYSTEM_ROOT_GUID.cases, 'Cases', [code('CASE-ANA', 'Ana')])
const CODES = [code('A', 'Saúde', [code('B', 'Fila')]), CASES]

const sel = (guid: string, start: number, end: number, codes: string[], more: Record<string, unknown> = {}) => ({
  guid, startPosition: start, endPosition: end,
  codings: codes.map((codeGuid, i) => ({ guid: `${guid}-${i}`, codeGuid, creatingUser: 'U1', creationDateTime: '2026-03-09T12:00:00Z' })),
  ...more
})

const tag = (categoryGuid: string, value: string, members: Partial<QDASet>): QDASet => ({
  guid: `${categoryGuid}:${value}`, name: value, categoryGuid, value, memberSourceGuids: [], memberCodeGuids: [], ...members
})

const result = (sourceGuid: string, selectionGuid: string, start: number, end: number, text: string, codes: string[] = [], more: Partial<QueryResult> = {}): QueryResult => ({
  sourceGuid, sourceName: `${sourceGuid}.txt`, selectionGuid, startPosition: start, endPosition: end, matchedText: text,
  contextBefore: '', contextAfter: '', matchedCodes: codes.map((guid) => ({ guid, name: '?' })), ...more
})

function context(sources: TextSource[], contents: Record<string, string>, tags: QDASet[] = [], more: Partial<TableContext> = {}): TableContext {
  return {
    sources, sourceContents: contents, codes: CODES, tags,
    categories: ['city', 'sex', 'kind', 'role'].map((guid) => ({ guid, name: guid, type: 'text' as const })),
    folders: [], sourceFolder: {}, cases: {}, memos: [], users: [{ guid: 'U1', name: 'Bia' }], ...more
  }
}

describe('rows of a text document', () => {
  // The emoji is one code point and two UTF-16 units.
  const content = 'linha um 😀\nfila no posto\nfim'
  const source: TextSource = {
    guid: 'D', name: 'D.txt', sourceType: 'text',
    selections: [
      sel('s1', 11, 24, ['B', 'CASE-ANA']),
      sel('s2', 0, 24, ['CASE-ANA']),
      sel('s3', 25, 28, ['A'])
    ]
  }
  const rows = rowsFromQueryResults(
    [result('D', 's1', 11, 24, 'fila no posto', ['B', 'CASE-ANA']), result('D', 's3', 25, 28, 'fim', ['A'])],
    context([source], { D: content }, [
      tag('city', 'Recife', { memberSourceGuids: ['D'] }),
      tag('city', 'recife', { memberCodeGuids: ['CASE-ANA'] }),
      tag('sex', 'F', { memberCodeGuids: ['CASE-ANA'] })
    ], {
      folders: [{ guid: 'f1', name: 'Campo', parentGuid: null }, { guid: 'f2', name: 'Norte', parentGuid: 'f1' }],
      sourceFolder: { D: 'f2' },
      memos: [{ guid: 'm', type: 'content', title: 'Nota', content: 'revisar', createdDateTime: '', sourceGuid: 'D', startPosition: 16, endPosition: 18 }]
    })
  )

  it('says where the passage is', () => {
    expect(rows.map((r) => r.line)).toEqual([2, 3])
    expect(rows[0].folderPath).toBe('Campo / Norte')
    expect(rows[0].page).toBeUndefined()
  })

  it('lists the researcher codes only, with their path, and the case as a case', () => {
    expect(rows[0].codes).toEqual([{ guid: 'B', name: 'Fila', path: 'Saúde › Fila' }])
    expect(rows[0].cases).toEqual([{ codeGuid: 'CASE-ANA', name: 'Ana', role: 'participant' }])
    expect(rows[1].cases).toEqual([])
  })

  it('gives a passage the attributes of its document and of who speaks it', () => {
    expect(rows[0].attributes).toEqual({ city: 'recife', sex: 'F' })
    expect(rows[1].attributes).toEqual({ city: 'Recife' })
  })

  it('says who coded it and when, and brings the notes on it', () => {
    expect(rows[0]).toMatchObject({ coder: 'Bia', codedAt: '2026-03-09', memo: 'Nota: revisar', origin: 'coded' })
    expect(rows[1].memo).toBeUndefined()
  })

  it('offers only the columns that have something', () => {
    const ids = segmentColumns({ rows, attributes: attributeColumns(rows, context([], {}).categories) }).map((c) => c.id)
    expect(ids).toEqual(expect.arrayContaining(['document', 'folder', 'line', 'text', 'codes', 'cases', 'attr:city', 'attr:sex', 'memo']))
    expect(ids).not.toContain('page')
    expect(ids).not.toContain('respondent')
    expect(ids).not.toContain('attr:kind')
  })
})

describe('rows of a questionnaire', () => {
  const source: TextSource = {
    guid: 'Q', name: 'q.csv', sourceType: 'survey', selections: [sel('c', 0, 4, ['A'], { surveyCell: { respondentId: 'r1', questionId: 'q1' } })],
    formatData: {
      survey: {
        name: 'q', columns: [], metadataColumnIds: [],
        questions: [{ id: 'q1', text: 'Como foi?', rawText: '', type: 'open-ended', columns: [] }],
        respondents: [{ id: 'r1', displayName: 'Carla', metadata: {}, answers: { q1: 'bom demais' } }]
      }
    }
  }

  it('has respondent and question, their attributes, and no line', () => {
    const [row] = rowsFromQueryResults(
      [result('Q', 'c', 0, 4, 'bom ', ['A'], { surveyCell: { respondentId: 'r1', questionId: 'q1' } })],
      context([source], { Q: 'a,b' }, [
        tag('sex', 'F', { memberSurveyRespondents: [{ sourceGuid: 'Q', id: 'r1' }] }),
        tag('kind', 'aberta', { memberSurveyQuestions: [{ sourceGuid: 'Q', id: 'q1' }] }),
        tag('city', 'Natal', { memberSourceGuids: ['Q'] })
      ])
    )
    expect(row.respondent).toEqual({ id: 'r1', label: 'Carla' })
    expect(row.question).toEqual({ id: 'q1', label: 'Como foi?' })
    expect(row.line).toBeUndefined()
    expect(row.attributes).toEqual({ sex: 'F', kind: 'aberta', city: 'Natal' })
  })
})

describe('rows of other kinds of document', () => {
  it('a PDF has pages, whether the passage is text or an area', () => {
    const pdf: TextSource = {
      guid: 'P', name: 'p.pdf', sourceType: 'pdf', formatData: { pdfPageOffsets: [0, 100, 200] },
      selections: [sel('box', 0, 0, ['A'], { pdfRegion: { page: 3, x: 1, y: 1, width: 5, height: 5 } })]
    }
    const rows = rowsFromQueryResults([result('P', 'text-match-P-150', 150, 154, 'fila'), result('P', 'box', 0, 0, '', ['A'])], context([pdf], { P: '' }))
    expect(rows.map((r) => r.page)).toEqual([2, 3])
    expect(rows.every((r) => r.line === undefined)).toBe(true)
    // A search's occurrence has no code and no coder.
    expect(rows[0]).toMatchObject({ origin: 'match', codes: [] })
    expect([rows[0].coder, rows[0].selectionGuid]).toEqual([undefined, undefined])
  })

  it('a transcript has times, from its lines when the result has none', () => {
    const audio: TextSource = { guid: 'V', name: 'v.mp3', sourceType: 'audio', formatData: { lineTimes: { '0': 5, '1': 65, '2': 3700 } }, selections: [] }
    const [row] = rowsFromQueryResults([result('V', 'text-match-V-4', 4, 7, 'dois')], context([audio], { V: 'um\ndois\ntres' }))
    expect([row.line, row.timeStart, row.timeEnd]).toEqual([2, 65, 3700])
    expect(clockTime(row.timeStart!)).toBe('00:01:05')
  })

  it('a document that is one case from beginning to end needs no passage', () => {
    const doc: TextSource = { guid: 'W', name: 'w.txt', sourceType: 'text', selections: [] }
    const [row] = rowsFromQueryResults([result('W', 'text-match-W-0', 0, 1, 'x')], context([doc], { W: 'x' }, [], {
      cases: { 'CASE-ANA': { codeGuid: 'CASE-ANA', role: 'participant', aliases: [], wholeSourceGuids: ['W'] } }
    }))
    expect(row.cases.map((c) => c.name)).toEqual(['Ana'])
  })
})

describe('who is heard in a passage', () => {
  // The interview is Ana's from beginning to end; what is marked as the
  // moderator's is the moderator's, not both's.
  const codes = [code('A', 'Saúde'), code(SYSTEM_ROOT_GUID.cases, 'Cases', [code('ANA', 'Ana'), code('MOD', 'Mod')])]
  const doc: TextSource = { guid: 'D', name: 'D.txt', sourceType: 'text', selections: [sel('m', 10, 20, ['MOD']), sel('c', 30, 34, ['A'])] }
  const rows = rowsFromQueryResults(
    [
      result('D', 'text-match-D-12', 12, 16, 'fila', []),
      result('D', 'text-match-D-18', 18, 24, 'posto', []),
      result('D', 'c', 30, 34, 'bom ', ['A'])
    ],
    context([doc], { D: 'x'.repeat(40) }, [
      tag('sex', 'F', { memberCodeGuids: ['ANA'] }),
      tag('role', 'mediação', { memberCodeGuids: ['MOD'] }),
      tag('city', 'Natal', { memberSourceGuids: ['D'] })
    ], {
      codes,
      cases: {
        ANA: { codeGuid: 'ANA', role: 'participant', aliases: [], wholeSourceGuids: ['D'] },
        MOD: { codeGuid: 'MOD', role: 'moderator', aliases: [], wholeSourceGuids: [] }
      }
    })
  )

  it('is whoever speaks any part of it, the owner only where no one else does', () => {
    expect(rows.map((r) => r.cases.map((c) => c.name))).toEqual([['Mod'], ['Mod', 'Ana'], ['Ana']])
    expect(rows[0].cases[0].role).toBe('moderator')
  })

  it('brings the characteristics of the document and of the cases heard', () => {
    expect(rows[0].attributes).toEqual({ role: 'mediação', city: 'Natal' })
    expect(rows[2].attributes).toEqual({ sex: 'F', city: 'Natal' })
  })

  it('has a column for the role when the moderator is among the rows, and names speakers in a concordance', () => {
    const column = (list: ReturnType<typeof segmentColumns>, id: string) => list.find((c) => c.id === id)!
    expect(column(segmentColumns({ rows, attributes: [] }), 'caseRole').defaultVisible).toBe(true)
    expect(column(segmentColumns({ rows: [rows[2]], attributes: [] }), 'caseRole').defaultVisible).toBe(false)
    expect(column(kwicColumns(1, rows), 'cases').get(rows[1])).toBe('Mod; Ana')
    expect(kwicColumns(1).map((c) => c.id)).toEqual(['document', 'left', 'match', 'right'])
  })
})

describe('concordance', () => {
  const match = (sourceGuid: string, before: string, text: string, after: string) =>
    result(sourceGuid, `text-match-${sourceGuid}-${before.length}`, before.length, before.length + text.length, text, [], { contextBefore: before, contextAfter: after })
  const sources = ['a', 'b', 'c'].map((guid): TextSource => ({ guid, name: guid, sourceType: 'text', selections: [] }))
  const rows = rowsFromQueryResults(
    [
      match('a', 'a nossa ', 'escol', 'a nova abriu ontem'),
      match('b', 'uma velha ', 'escol', 'a antiga, fechou'),
      match('c', 'sem ', 'escol', 'as nova fila')
    ],
    context(sources, {})
  )
  const ordered = (word: 1 | 2 | 3, side: 'left' | 'right') =>
    applyGridState(rows, kwicColumns(word), { sort: [{ columnId: side, descending: false }], filters: {} }, 'pt-BR').map((r) => r.sourceGuid)

  it('is offered only when every row is an occurrence of a search', () => {
    expect(isConcordance(rows)).toBe(true)
    expect(isConcordance([])).toBe(false)
    expect(isConcordance([rows[0], { ...rows[1], origin: 'coded' }])).toBe(false)
  })

  it('counts words beside the whole word the term is in', () => {
    expect(sideWords(rows[0], 'right')).toEqual(['nova', 'abriu', 'ontem'])
    expect(sideWords(rows[0], 'left')).toEqual(['nossa', 'a'])
  })

  it('orders by the first, second or third word to either side', () => {
    expect(ordered(1, 'right')).toEqual(['b', 'a', 'c'])
    expect(ordered(2, 'right')).toEqual(['a', 'b', 'c'])
    expect(ordered(1, 'left')).toEqual(['a', 'c', 'b'])
    // A row with no word that far out comes last.
    expect(ordered(2, 'left')).toEqual(['a', 'b', 'c'])
  })
})

describe('any code', () => {
  const data = {
    codes: [{ guid: 'A', name: 'A' }, { guid: 'B', name: 'B' }],
    sources: [{ guid: 'D', name: 'D.txt', sourceType: 'text' }, { guid: 'I', name: 'i.png', sourceType: 'image' }],
    sourceContents: { D: '0123456789', I: '' },
    sourceSelections: {
      D: [sel('x', 0, 4, ['A']), sel('y', 2, 6, ['B']), sel('z', 8, 9, ['gone'])],
      I: [
        sel('p', 0, 0, ['A'], { pdfRegion: { page: 1, x: 0, y: 0, width: 5, height: 10 } }),
        sel('q', 0, 0, ['B'], { pdfRegion: { page: 1, x: 0, y: 0, width: 5, height: 5 } })
      ]
    },
    pageSizes: { I: { p1: { w: 10, h: 10 } } }
  } as unknown as AnalysisInitData

  it('counts overlapping passages of different codes once, in the measure of each kind of document', () => {
    const columns = [{ id: 'd', sourceGuids: ['D'] }, { id: 'i', sourceGuids: ['I'] }, { id: 'both', sourceGuids: ['D', 'I'] }, { id: 'none', sourceGuids: [] }]
    expect(anyCodeRow(columns, data)).toEqual([60, 50, 55, 0])
  })
})

describe('any code where kinds of marking mix', () => {
  const data = (sources: unknown[], sourceContents: unknown, sourceSelections: unknown, more: unknown = {}) => ({
    codes: [{ guid: 'A', name: 'A' }, { guid: 'B', name: 'B' }], sources, sourceContents, sourceSelections, ...(more as object)
  }) as unknown as AnalysisInitData

  it('is never less than one of the codes on a PDF with text and areas', () => {
    const pdf = data([{ guid: 'P', name: 'p.pdf', sourceType: 'pdf' }], { P: '0123456789' }, {
      P: [sel('t', 0, 5, ['A']), sel('b', 0, 0, ['B'], { pdfRegion: { page: 1, x: 0, y: 0, width: 1, height: 10 } })]
    }, { pageSizes: { P: { p1: { w: 10, h: 10 } } } })
    // A alone is 50% of the text; B alone 10% of the page.
    expect(anyCodeRow([{ id: 'p', sourceGuids: ['P'] }], pdf)).toEqual([50])
  })

  it('keeps what was marked on the time line when the transcript has no times', () => {
    const video = data([{ guid: 'V', name: 'v.mp4', sourceType: 'video', duration: 100 }], { V: '0123456789' }, {
      V: [sel('time', 0, 0, ['A'], { timeRange: { startTime: 0, endTime: 40 } }), sel('words', 0, 1, ['B'])]
    })
    expect(anyCodeRow([{ id: 'v', sourceGuids: ['V'] }], video)).toEqual([40])
  })
})

describe('what the columns say of a search', () => {
  const doc: TextSource = { guid: 'D', name: 'D.txt', sourceType: 'text', selections: [] }

  it('has no codes column when no row has a code: empty cells would read as "not coded"', () => {
    const rows = rowsFromQueryResults([result('D', 'text-match-D-0', 0, 1, 'x')], context([doc], { D: 'x' }))
    const ids = segmentColumns({ rows, attributes: [] }).map((c) => c.id)
    expect(ids).not.toContain('codes')
    expect(ids).not.toContain('codePaths')
  })

  it('counts a term found for a relation between passages as an occurrence', () => {
    const rows = rowsFromQueryResults([result('D', 'text-span-0', 0, 1, 'x')], context([doc], { D: 'x' }))
    expect(isConcordance(rows)).toBe(true)
  })
})

describe('size', () => {
  it('5,000 results over 1,000 documents and 25,000 respondents', () => {
    const respondents = Array.from({ length: 25000 }, (_, i) => ({ id: `r${i}`, displayName: `R${i}`, metadata: {}, answers: {} }))
    const survey: TextSource = {
      guid: 'S', name: 's.csv', sourceType: 'survey', selections: [],
      formatData: { survey: { name: 's', columns: [], metadataColumnIds: [], respondents, questions: [{ id: 'q', text: 'q', rawText: '', type: 'open-ended', columns: [] }] } }
    }
    const body = Array.from({ length: 200 }, (_, i) => `fala número ${i} sobre a fila`).join('\n')
    const docs: TextSource[] = Array.from({ length: 999 }, (_, d) => ({
      guid: `d${d}`, name: `d${d}.txt`, sourceType: 'text' as const,
      selections: [sel(`s${d}`, 0, 10, ['A']), sel(`t${d}`, 0, 2000, ['CASE-ANA'])]
    }))
    const tags = [
      ...Array.from({ length: 5 }, (_, v) => tag('city', `c${v}`, { memberSurveyRespondents: respondents.filter((_, i) => i % 5 === v).map((r) => ({ sourceGuid: 'S', id: r.id })) })),
      ...Array.from({ length: 4 }, (_, v) => tag('sex', `s${v}`, { memberSourceGuids: docs.filter((_, i) => i % 4 === v).map((d) => d.guid) }))
    ]
    const results: QueryResult[] = [
      ...Array.from({ length: 2000 }, (_, i) => result('S', `text-match-S-r${i}`, 0, 3, 'abc', [], { surveyCell: { respondentId: `r${i * 12}`, questionId: 'q' } })),
      ...Array.from({ length: 3000 }, (_, i) => result(`d${i % 999}`, `s${i % 999}`, i % 100, (i % 100) + 8, 'um trecho', ['A']))
    ]
    const contents = Object.fromEntries(docs.map((d) => [d.guid, body]))
    // Half the documents are a case's from beginning to end.
    const ctx = context([survey, ...docs], contents, tags, {
      cases: { 'CASE-ANA': { codeGuid: 'CASE-ANA', role: 'participant', aliases: [], wholeSourceGuids: docs.filter((_, i) => i % 2).map((d) => d.guid) } }
    })
    const start = performance.now()
    const rows = rowsFromQueryResults(results, ctx)
    const took = performance.now() - start
    console.info(`rowsFromQueryResults: ${rows.length} rows in ${took.toFixed(0)} ms`)
    expect(rows).toHaveLength(5000)
    expect(rows[1].attributes.city).toBe('c2')
    // Far above what it takes (tenths of a second), so a busy machine doesn't fail it.
    expect(took).toBeLessThan(25000)
  })
})
