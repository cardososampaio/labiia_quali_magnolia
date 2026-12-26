import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AnalysisInitData, PlainTextSelection } from '../../src/renderer/models/types'
import { applySurveyCellScope } from '../../src/renderer/components/Analysis/analysis-helpers'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { codedUnits, findPatterns, passagesOf, type PatternOptions } from '../../src/renderer/labiia/code-patterns/model'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { code, focusGroup, institutionalRules, openProject, source, type FixtureProject } from './fixtures/projects'

vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

const FIVE = [
  { id: 'D1', codes: ['A', 'B'] }, { id: 'D2', codes: ['A', 'B', 'C'] }, { id: 'D3', codes: ['A'] }, { id: 'D4', codes: ['B'] }, { id: 'D5', codes: [] }
]
const EXACT = { mode: 'exact', showNone: true } as const
const CONTAINS = { mode: 'contains', showNone: true } as const
const table = (found: ReturnType<typeof findPatterns>): Record<string, string[]> => Object.fromEntries(found.patterns.map((p) => [p.codes.join('+') || 'none', p.unitIds]))

describe('combinations of codes', () => {
  it('that are exact: one line for each set of codes, with the units that have it and no other', () => {
    const found = findPatterns(FIVE, ['A', 'B', 'C'], EXACT)
    expect(table(found)).toEqual({ 'A+B': ['D1'], 'A+B+C': ['D2'], A: ['D3'], B: ['D4'], none: ['D5'] })
    expect(found.patterns.map((p) => p.percent)).toEqual([20, 20, 20, 20, 20])
  })

  it('that contain the codes, with or without others', () => {
    const found = findPatterns(FIVE, ['A', 'B', 'C'], CONTAINS)
    expect(table(found)).toEqual({ A: ['D1', 'D2', 'D3'], B: ['D1', 'D2', 'D4'], 'A+B': ['D1', 'D2'], 'A+B+C': ['D2'], none: ['D5'] })
    expect(found.patterns.find((p) => p.codes.join() === 'A,B')!.percent).toBe(40)
  })

  it('depend on the codes chosen: without C, two units fall together', () => {
    expect(table(findPatterns(FIVE, ['A', 'B'], EXACT))['A+B']).toEqual(['D1', 'D2'])
  })

  it('change the percentages when "none of them" is left out', () => {
    const found = findPatterns(FIVE, ['A', 'B', 'C'], { mode: 'exact', showNone: false })
    expect(found.counted).toBe(4)
    expect(found.patterns.map((p) => p.percent)).toEqual([25, 25, 25, 25])
  })

  it('do not count a code twice', () => {
    expect(table(findPatterns([{ id: 'D', codes: ['A', 'A', 'A', 'B', 'A', 'A'] }], ['A', 'B'], EXACT))).toEqual({ 'A+B': ['D'] })
  })

  it('tell apart two projects with the same codes and the same pairs', () => {
    const three = [{ id: '1', codes: ['A', 'B', 'C'] }, { id: '2', codes: ['A'] }, { id: '3', codes: ['B'] }, { id: '4', codes: ['C'] }]
    const pairs = [{ id: '1', codes: ['A', 'B'] }, { id: '2', codes: ['A', 'C'] }, { id: '3', codes: ['B', 'C'] }, { id: '4', codes: [] }]
    const chosen = ['A', 'B', 'C']
    const seen = (units: typeof three): number[] => [['A', 'B'], ['A', 'C'], ['B', 'C']].map((p) => units.filter((u) => p.every((c) => u.codes.includes(c))).length)
    expect(seen(three)).toEqual(seen(pairs))
    expect(table(findPatterns(three, chosen, EXACT))).not.toEqual(table(findPatterns(pairs, chosen, EXACT)))
  })
})

const read = (options: Partial<PatternOptions> = {}, filter = {}) => {
  const data: AnalysisInitData = buildAnalysisInitData('codes-in-documents')
  return codedUnits(applySurveyCellScope(data, filter as never), data, {
    unit: 'document', sourceGuids: data.sources.map((s) => s.guid), chosen: ['A', 'B', 'C'], includeSubcodes: true, respondents: true, includeUncoded: true, ...options
  })
}
const codesOf = (units: ReturnType<typeof read>): Record<string, string[]> => Object.fromEntries(units.units.map((u) => [u.id, u.codes]))

describe('the codes of each unit', () => {
  it('of an institution are those of all its documents together', () => {
    openProject(institutionalRules())
    expect(codesOf(read())).toEqual({ R1: ['A', 'B'], R2: ['A', 'B', 'C'], R3: ['A'], R4: ['B'] })
    // The State has A in one document and B in the other: only it has both.
    expect(codesOf(read({ unit: 'case' }))).toEqual({ 'case:CITY': ['A', 'B', 'C'], 'case:STATE': ['A', 'B'] })
  })

  it('of a person are only of what they say, and whoever moderates is not one of them', () => {
    openProject(focusGroup())
    const units = read({ unit: 'case', chosen: ['X', 'Y'] })
    expect(units.units.map((u) => u.place)).toEqual([{ caseGuid: 'P07' }, { caseGuid: 'P08' }])
    const onlySecond = read({ unit: 'case', chosen: ['X', 'Y'], sourceGuids: ['F2'] })
    expect(codesOf(onlySecond)).toEqual({ 'case:P07': ['X'] })
    expect(onlySecond.outside).toBe(1)
  })

  describe('that nobody has coded, that has no text, and that is left out', () => {
    beforeEach(() => {
      const p: FixtureProject = institutionalRules()
      openProject({ ...p, contents: { ...p.contents, NEW: 'Art. 1 Ainda não lido.', VOID: '' }, sources: [...p.sources, source('NEW', 'Novo', []), source('VOID', 'Vazio', [])] })
    })

    it('are three different things', () => {
      const units = read({ sourceGuids: ['R1', 'R2', 'R3', 'NEW', 'VOID'] })
      expect(units).toMatchObject({ uncoded: 1, withoutText: 1, outside: 1 })
      expect(codesOf(units).NEW).toEqual([])
      expect(codesOf(units)).not.toHaveProperty('VOID')
    })

    it('and what nobody has coded is counted only when asked for', () => {
      expect(codesOf(read({ includeUncoded: false }))).not.toHaveProperty('NEW')
      // R4 has a code, though not one of these: it was read.
      expect(codesOf(read({ includeUncoded: false, chosen: ['A'] })).R4).toEqual([])
    })
  })

  it('count a subcode for the code above it, and no passage twice when both are chosen', () => {
    const p = institutionalRules()
    const [a, ...others] = p.codes
    openProject({ ...p, codes: [{ ...a, children: [code('A1', 'Portal')] }, ...others], labiia: EMPTY_DATA,
      sources: p.sources.map((s) => (s.guid === 'R3' ? { ...s, selections: s.selections.map((x) => ({ ...x, codings: [{ guid: 'k', codeGuid: 'A1' }] }) as PlainTextSelection) } : s)) })
    expect(codesOf(read()).R3).toEqual(['A'])
    expect(codesOf(read({ includeSubcodes: false })).R3).toEqual([])
    const both = read({ chosen: ['A', 'A1'] })
    const r3 = both.units.find((u) => u.id === 'R3')!
    expect(both.units.map((u) => u.id)).toEqual(['R1', 'R2', 'R3', 'R4'])
    expect(both.hierarchyOverlaps).toEqual([{ ancestorGuid: 'A', descendantGuid: 'A1' }])
    const pattern = findPatterns(both.units, ['A', 'A1'], EXACT).patterns.find((x) => x.unitIds.includes('R3'))!
    expect(pattern.codes).toEqual(['A', 'A1'])
    expect(passagesOf(r3, pattern)).toBe(1)
  })

  it('lead back to passages of the pattern only', () => {
    openProject(institutionalRules())
    const units = read()
    const found = findPatterns(units.units, ['A', 'B', 'C'], CONTAINS)
    const both = found.patterns.find((p) => p.codes.join() === 'A,B')!
    const r2 = units.units.find((u) => u.id === 'R2')!
    // R2 has a passage with C as well, which is not of this pattern.
    expect(r2.passages).toHaveLength(4)
    expect(passagesOf(r2, both)).toBe(3)
  })
})
