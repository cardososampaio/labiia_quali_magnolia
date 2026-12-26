/** What a code patterns analysis saves, and what stands for what is missing. */
import { documentFilterFromConfig } from '../../components/Analysis/documents-filter'
import type { PatternSettings } from './read'

export type SavedPatternsConfig = Partial<PatternSettings> & { guid?: string; name?: string }

export function settingsOf(saved?: SavedPatternsConfig): PatternSettings {
  return {
    docFilter: documentFilterFromConfig(saved),
    unit: saved?.unit ?? 'document',
    mode: saved?.mode ?? 'exact',
    selectedCodes: saved?.selectedCodes ?? [],
    includeSubcodes: saved?.includeSubcodes ?? true,
    respondents: saved?.respondents ?? true,
    showNone: saved?.showNone ?? true,
    includeUncoded: saved?.includeUncoded ?? true
  }
}
