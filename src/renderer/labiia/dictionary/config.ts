/** What a dictionary analysis keeps in the project: the dictionary, the
 *  choices and the review. The counts are never kept; they are made again
 *  from the texts, so a file never has numbers that its texts don't. */
import type { AnalysisInitData } from '../../models/types'
import { documentFilterFromConfig } from '../../components/Analysis/documents-filter'
import type { DocumentFilterState } from '../../components/DocumentSelector/DocumentSelector'
import { emptyDictionary, type Dictionary, type DictionaryOptions } from './model'
import type { DictionaryUnit, ReadingOptions } from './reading'
import type { Decisions } from './run'
import { MEASURES, type Measure } from './tables'

export interface DictionaryConfig extends ReadingOptions {
  docFilter: DocumentFilterState
  dictionary: Dictionary
  options: DictionaryOptions
  measure: Measure
  decisions: Decisions
  /** What the last result was made of; without it, the analysis was never run. */
  signature?: string
}

export type SavedDictionaryConfig = Partial<DictionaryConfig> & { guid?: string; name?: string }

const UNITS: readonly DictionaryUnit[] = ['document', 'respondent', 'case']

export function configOf(saved?: SavedDictionaryConfig): DictionaryConfig {
  const categories = saved?.dictionary?.categories
  return {
    docFilter: documentFilterFromConfig(saved),
    unit: UNITS.find((u) => u === saved?.unit) ?? 'document',
    participantsOnly: !!saved?.participantsOnly,
    ignoreLabels: !!saved?.ignoreLabels,
    dictionary: categories?.length ? { categories: categories.map((c) => ({ id: c.id, name: c.name ?? '', terms: c.terms ?? '' })) } : emptyDictionary(),
    options: { ignoreAccents: !!saved?.options?.ignoreAccents, longestOnly: !!saved?.options?.longestOnly },
    measure: MEASURES.find((m) => m === saved?.measure) ?? 'count',
    decisions: saved?.decisions ?? {},
    ...(saved?.signature ? { signature: saved.signature } : {})
  }
}

/** The units this project can be read by. */
export function unitsOf(data: AnalysisInitData): DictionaryUnit[] {
  return UNITS.filter((u) =>
    u === 'document' || (u === 'respondent' ? data.sources.some((s) => s.sourceType === 'survey') : !!data.labiia?.cases.length))
}
