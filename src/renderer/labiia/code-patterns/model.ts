/**
 * Which combinations of the chosen codes occur, and in which units.
 *
 * Pairs do not answer this: two projects may have the same codes and the
 * same pairs, and only one of them a person who has all three. So each unit
 * is looked at whole, by the set of chosen codes it has; how many times it
 * has each does not matter. Only combinations some unit has are listed.
 *
 * What a unit is changes the question: codes in two documents of one person
 * are a combination of the person, and of neither document.
 */
import type { AnalysisInitData } from '../../models/types'
import { buildClusteringInput, findSelectedHierarchyOverlaps, type HierarchyOverlap, type IndexedSelection } from '../coding-units/units'
import { expandCodes, sourceOfUnit } from '../units'

export type PatternUnit = 'document' | 'case'
/** 'exact': these codes and none of the other chosen ones. 'contains': these, with or without others. */
export type PatternMode = 'exact' | 'contains'

export interface Pattern {
  key: string
  /** In the order they were chosen; empty for "none of them". */
  codes: string[]
  unitIds: string[]
  /** Of the units counted, 0 to 100. */
  percent: number
}

export interface PatternsFound { patterns: Pattern[]; counted: number }

export function findPatterns(units: { id: string; codes: Iterable<string> }[], chosen: readonly string[], options: { mode: PatternMode; showNone: boolean }): PatternsFound {
  const observed = new Map<string, { codes: string[]; own: string[] }>()
  const sets = units.map(({ id, codes }) => {
    const has = new Set(codes)
    const own = chosen.filter((c) => has.has(c))
    return { id, own, has: new Set(own) }
  }).filter(({ own }) => options.showNone || own.length > 0)
  for (const { id, own } of sets) {
    const key = own.join('\n')
    const same = observed.get(key)
    if (same) same.own.push(id)
    else observed.set(key, { codes: own, own: [id] })
  }
  const patterns = [...observed].map(([key, { codes, own }]): Pattern => {
    // Every unit "contains" none of the codes, so that row is always the exact one.
    const unitIds = options.mode === 'exact' || codes.length === 0 ? own : sets.filter(({ has }) => codes.every((c) => has.has(c))).map(({ id }) => id)
    return { key, codes, unitIds, percent: (100 * unitIds.length) / sets.length }
  })
  const place = (p: Pattern): number[] => p.codes.map((c) => chosen.indexOf(c))
  const inOrder = (a: number[], b: number[]): number => { const i = a.findIndex((v, k) => v !== b[k]); return i < 0 ? 0 : a[i] - b[i] }
  patterns.sort((a, b) => Number(a.codes.length === 0) - Number(b.codes.length === 0)
    || b.unitIds.length - a.unitIds.length || a.codes.length - b.codes.length || inOrder(place(a), place(b)))
  return { patterns, counted: sets.length }
}

/** What a unit is, for opening what was counted in it. */
export type UnitPlace = { caseGuid: string } | { sourceGuid: string; respondentId?: string }

export interface CodedUnit {
  id: string
  label: string
  place: UnitPlace
  codes: string[]
  /** The unit's passages with a chosen code. */
  passages: IndexedSelection[]
}

export interface PatternOptions {
  unit: PatternUnit
  sourceGuids: string[]
  chosen: string[]
  includeSubcodes: boolean
  /** Each row of a spreadsheet is a unit, and not the spreadsheet. */
  respondents: boolean
  /** Count also the units that have no coding of any code. */
  includeUncoded: boolean
}

export interface CodedUnits {
  units: CodedUnit[]
  /** With text or passages, and no code at all: maybe nobody has read them yet. */
  uncoded: number
  /** Documents the filter leaves out, or participants who don't speak in those chosen. */
  outside: number
  /** Documents with neither text nor passages. */
  withoutText: number
  hierarchyOverlaps: HierarchyOverlap[]
}

/** `data` is what the filter leaves (applySurveyCellScope); `everything` is the project. */
export function codedUnits(data: AnalysisInitData, everything: Pick<AnalysisInitData, 'sources'>, o: PatternOptions): CodedUnits {
  // Read with every code, so that a unit without the chosen ones can be told
  // from a unit without any.
  const all = data.codes.filter((c) => c.isCodable).map((c) => c.guid)
  const prepared = buildClusteringInput(data, {
    sourceGuids: o.sourceGuids, selectedCodeGuids: all, target: o.unit === 'case' ? 'cases' : 'documents', unit: o.unit,
    includeSubcodes: false, expandSurveyRespondents: o.respondents, measure: 'cosine', linkage: 'average', minReferences: 1
  })
  const chosenOf = new Map<string, string[]>()
  for (const c of o.chosen) for (const member of expandCodes(data, [c], o.includeSubcodes)) chosenOf.set(member, [...(chosenOf.get(member) ?? []), c])

  const roles = new Map((data.labiia?.cases ?? []).map((c) => [c.codeGuid, c.role]))
  const kinds = new Map(data.sources.map((s) => [s.guid, s.sourceType]))
  const hasText = (g: string): boolean => kinds.get(g) === 'survey'
    ? (data.surveyCodableCells?.[g] ?? []).some((c) => c.text.trim() !== '')
    : ['image', 'audio', 'video'].includes(kinds.get(g) ?? '') || !!data.sourceContents[g]?.trim()

  const ids = prepared.request.units.map((u) => u.id)
  const out: CodedUnits = { units: [], uncoded: 0, outside: 0, withoutText: 0, hierarchyOverlaps: findSelectedHierarchyOverlaps(data.codes, o.chosen, o.includeSubcodes) }
  let participantsHeard = 0
  for (const id of ids) {
    const place = placeOf(id)
    // Whoever moderates is not one of the people compared.
    if ('caseGuid' in place) {
      if (roles.get(place.caseGuid) !== 'participant') continue
      participantsHeard++
    }
    const entries = prepared.unitSelections.get(id) ?? []
    if (entries.length === 0) {
      if ('sourceGuid' in place && !place.respondentId && !hasText(place.sourceGuid)) { out.withoutText++; continue }
      out.uncoded++
      if (!o.includeUncoded) continue
    }
    const passages = entries.flatMap((e) => {
      const matchedCodes = [...new Set(e.matchedCodes.flatMap((c) => chosenOf.get(c) ?? []))]
      return matchedCodes.length > 0 ? [{ ...e, matchedCodes }] : []
    })
    const has = new Set(passages.flatMap((p) => p.matchedCodes))
    out.units.push({ id, label: prepared.unitLabels.get(id) ?? id, place, codes: o.chosen.filter((c) => has.has(c)), passages })
  }
  out.outside = o.unit === 'case'
    ? [...roles.values()].filter((r) => r === 'participant').length - participantsHeard
    : everything.sources.length - o.sourceGuids.length
  return out
}

/** Reads the ids coding-units gives its units. */
function placeOf(id: string): UnitPlace {
  return id.startsWith('case:') ? { caseGuid: id.slice(5) } : sourceOfUnit(id)
}

/** How many passages of a unit have a code of the pattern: each counts once. */
export function passagesOf(unit: CodedUnit, pattern: Pattern): number {
  return unit.passages.filter((p) => p.matchedCodes.some((c) => pattern.codes.includes(c))).length
}
