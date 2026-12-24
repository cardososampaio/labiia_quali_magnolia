import { describe, expect, it } from 'vitest'
import { computeNewCodes } from '../../src/renderer/labiia/new-codes/model'
import { buildNewCodesSvg, PRINT_COLORS } from '../../src/renderer/labiia/new-codes/chart'

const code = (guid: string, parentGuid?: string) => ({ guid, name: guid.toLowerCase(), isCodable: true, parentGuid })
const source = (guid: string, name = guid) => ({ guid, name })
/** One passage per coding: [code, day or nothing]. */
const coded = (...codings: [string, number?][]) =>
  codings.map(([codeGuid, day], i) => ({
    guid: `s${i}`, startPosition: i, endPosition: i + 1,
    codings: [{ guid: `c${i}`, codeGuid, ...(day ? { creationDateTime: `2030-01-${String(day).padStart(2, '0')}T10:00:00Z` } : {}) }]
  }))

const data = (codes: ReturnType<typeof code>[], selections: Record<string, ReturnType<typeof coded>>) => ({
  codes, sources: Object.keys(selections).map((g) => source(g)), sourceSelections: selections
})

const names = (r: ReturnType<typeof computeNewCodes>) => r.rows.map((row) => [row.sourceGuid, row.newCodes.map((c) => c.guid), row.total])

describe('new codes per document', () => {
  it('orders documents by their first coding and counts each code where it was first applied', () => {
    const d = data([code('A'), code('B'), code('C')], {
      late: coded(['A', 5], ['C', 6]),
      early: coded(['A', 1], ['B', 2])
    })
    expect(names(computeNewCodes(d, ['late', 'early']))).toEqual([['early', ['A', 'B'], 2], ['late', ['C'], 3]])
  })

  it('gives a code created late to the document it was first applied in, even after going back', () => {
    // "B" is born in the second document and applied to the first afterwards.
    const d = data([code('A'), code('B')], {
      one: coded(['A', 1], ['B', 9]),
      two: coded(['A', 3], ['B', 4])
    })
    expect(names(computeNewCodes(d, ['one', 'two']))).toEqual([['one', ['A'], 1], ['two', ['B'], 2]])
  })

  it('counts subcodes on their own and not a code that only groups them', () => {
    const d = data([code('P'), code('K', 'P')], { one: coded(['K', 1]) })
    const result = computeNewCodes(d, ['one'])
    expect(result.codeCount).toBe(1)
    expect(result.rows[0].newCodes).toEqual([{ guid: 'K', name: 'p › k' }])
  })

  it('puts documents without any date at the end, marked, and leaves uncoded ones out', () => {
    const d = data([code('A'), code('B'), code('C')], {
      imported: coded(['A'], ['B']),
      mine: coded(['A', 2], ['C']),
      blank: []
    })
    const result = computeNewCodes(d, ['imported', 'mine', 'blank'])
    expect(names(result)).toEqual([['mine', ['A', 'C'], 2], ['imported', ['B'], 3]])
    expect(result.rows.map((r) => r.firstCodedAt === null)).toEqual([false, true])
    expect(result.undatedDocuments).toBe(1)
    expect(result.uncodedDocuments).toBe(1)
  })

  it('looks only at the documents chosen and ignores codes that are not of the research', () => {
    const d = data([code('A')], { one: coded(['A', 1], ['case-code', 1]), two: coded(['A', 2]) })
    expect(names(computeNewCodes(d, ['two']))).toEqual([['two', ['A'], 1]])
    expect(computeNewCodes(d, ['one', 'two']).codeCount).toBe(1)
  })

  it('stays fast with a thousand documents', () => {
    const codes = Array.from({ length: 500 }, (_, i) => code(`K${i}`))
    const selections = Object.fromEntries(Array.from({ length: 1000 }, (_, d) =>
      [`d${d}`, coded(...Array.from({ length: 25 }, (_, i) => [`K${(d + i) % 500}`, 1 + (d % 28)] as [string, number]))]))
    const started = performance.now()
    const result = computeNewCodes(data(codes, selections), Object.keys(selections))
    expect(performance.now() - started).toBeLessThan(2000)
    expect(result.codeCount).toBe(500)
  })

  it('escapes names in the figure', () => {
    const d = data([code('A')], { one: coded(['A', 1]) })
    const svg = buildNewCodesSvg(computeNewCodes({ ...d, sources: [source('one', '<b>&"')] }, ['one']), PRINT_COLORS, {
      newCodes: 'new', total: 'total', codes: 'codes', documents: 'documents', undated: 'no date', tooltip: (r) => r.name
    })
    expect(svg).toContain('&lt;b&gt;&amp;&quot;')
    expect(svg).not.toContain('<b>')
  })
})
