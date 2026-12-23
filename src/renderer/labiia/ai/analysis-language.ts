/**
 * The language of an AI analysis: the interface's when it is created, kept
 * in the analysis from then on (`RunSpec.language`), so it is resumed in the
 * language it began in. An interface in a language the method was not
 * translated to works in English.
 */
import { i18n } from '../../i18n'

export type AnalysisLanguage = 'pt' | 'es' | 'en'

export function analysisLanguage(interfaceLanguage: string = i18n.language): AnalysisLanguage {
  const base = (interfaceLanguage || 'en').toLowerCase().split('-')[0]
  return base === 'pt' || base === 'es' ? base : 'en'
}
