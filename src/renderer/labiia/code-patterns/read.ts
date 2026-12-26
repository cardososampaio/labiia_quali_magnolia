/** A code patterns analysis worked out from its settings: on screen, in files and in reports. */
import type { AnalysisInitData } from '../../models/types'
import type { DocumentFilterState } from '../../components/DocumentSelector/DocumentSelector'
import { applySurveyCellScope, filteredSourcesOf } from '../../components/Analysis/analysis-helpers'
import { t } from '../../i18n'
import type { ColumnDef } from '../tables/columns'
import { codePaths } from '../new-codes/model'
import { codedUnits, findPatterns, type CodedUnit, type CodedUnits, type Pattern, type PatternMode, type PatternsFound, type PatternUnit } from './model'

export interface PatternSettings {
  docFilter: DocumentFilterState
  unit: PatternUnit
  mode: PatternMode
  selectedCodes: string[]
  includeSubcodes: boolean
  respondents: boolean
  showNone: boolean
  includeUncoded: boolean
}

export interface PatternsRead {
  scoped: AnalysisInitData
  sourceGuids: string[]
  chosen: string[]
  read: CodedUnits
  found: PatternsFound
  unitOf: Map<string, CodedUnit>
  /** With the codes above it only when another chosen code has the same name. */
  nameOf: (codeGuid: string) => string
}

export function readPatterns(data: AnalysisInitData, s: PatternSettings): PatternsRead {
  const scoped = applySurveyCellScope(data, s.docFilter)
  const sourceGuids = filteredSourcesOf(data, s.docFilter)
  // A code that only groups others has passages through them.
  const usable = new Set(data.codes.filter((c) => c.isCodable || s.includeSubcodes).map((c) => c.guid))
  const chosen = s.selectedCodes.filter((g) => usable.has(g))
  const read = codedUnits(scoped, data, { unit: s.unit, sourceGuids, chosen, includeSubcodes: s.includeSubcodes, respondents: s.respondents, includeUncoded: s.includeUncoded })
  const paths = codePaths(data.codes)
  const names = new Map(data.codes.map((c) => [c.guid, c.name]))
  const shown = chosen.map((g) => names.get(g))
  return {
    scoped, sourceGuids, chosen, read,
    found: findPatterns(read.units, chosen, s),
    unitOf: new Map(read.units.map((u) => [u.id, u])),
    nameOf: (g) => (shown.indexOf(names.get(g)) !== shown.lastIndexOf(names.get(g)) ? paths.get(g) : names.get(g)) ?? g
  }
}

export function patternName(pattern: Pattern, nameOf: (codeGuid: string) => string): string {
  return pattern.codes.length > 0 ? pattern.codes.map(nameOf).join(' + ') : t('labiia.patterns.none')
}

/** The heading says what is counted and how, so a file or a report says it too. */
export function unitsHeading(s: Pick<PatternSettings, 'unit' | 'mode'>): string {
  if (s.unit === 'case') return t(s.mode === 'exact' ? 'labiia.patterns.casesExact' : 'labiia.patterns.casesContaining')
  return t(s.mode === 'exact' ? 'labiia.patterns.documentsExact' : 'labiia.patterns.documentsContaining')
}

export function patternColumns(s: Pick<PatternSettings, 'unit' | 'mode'>, r: PatternsRead): ColumnDef<Pattern>[] {
  return [
    { id: 'pattern', header: () => t('labiia.patterns.pattern'), get: (p) => patternName(p, r.nameOf), kind: 'text', defaultVisible: true, width: 340 },
    { id: 'units', header: () => unitsHeading(s), get: (p) => p.unitIds.length, kind: 'number', defaultVisible: true, width: 230 },
    { id: 'percent', header: () => t('labiia.patterns.percent'), get: (p) => Math.round(p.percent * 10) / 10, kind: 'number', defaultVisible: true, width: 100 },
    { id: 'members', header: () => t('labiia.patterns.members'), get: (p) => p.unitIds.map((id) => r.unitOf.get(id)?.label ?? id).join('; '), kind: 'text', defaultVisible: true, width: 420, long: true }
  ]
}

/** What the numbers leave out, and why. */
export function patternNotices(s: PatternSettings, r: PatternsRead): string[] {
  const { read, found } = r
  return [
    t('labiia.patterns.counted', { count: found.counted }),
    s.mode === 'contains' ? t('labiia.patterns.containsNote') : '',
    !s.showNone && read.units.length > found.counted ? t('labiia.patterns.noneLeftOut', { count: read.units.length - found.counted }) : '',
    read.uncoded > 0 ? t(s.includeUncoded ? 'labiia.patterns.uncodedCounted' : 'labiia.patterns.uncodedLeftOut', { count: read.uncoded }) : '',
    read.withoutText > 0 ? t('labiia.patterns.withoutText', { count: read.withoutText }) : '',
    read.outside > 0 ? t(s.unit === 'case' ? 'labiia.patterns.outsideCases' : 'labiia.patterns.outsideDocuments', { count: read.outside }) : ''
  ].filter(Boolean)
}
