/**
 * What the cells of Codes in Documents count. It is part of the saved
 * analysis, so a table read as presence is presence again when it is opened,
 * and in the report.
 */
import { t } from '../i18n'

/** `cases`: how many people, of those who speak there (cases/count-cases.ts). */
export type CrosstabMeasure = 'references' | 'presence' | 'cases'

/** An analysis saved without a measure counts references, as it always did. */
export function measureOf(config: { measure?: unknown } | undefined): CrosstabMeasure {
  return config?.measure === 'presence' || config?.measure === 'cases' ? config.measure : 'references'
}

/** What a report shows: presence or not is the choice made on the report's
 *  item, when there is one, or else the analysis's own. */
export function reportMeasure(config: { measure?: unknown } | undefined, options: { binary?: boolean }): CrosstabMeasure {
  const own = measureOf(config)
  if (options.binary === undefined) return own
  if (options.binary) return 'presence'
  return own === 'presence' ? 'references' : own
}

export function reportAsPresence(config: { measure?: unknown } | undefined, options: { binary?: boolean }): boolean {
  return reportMeasure(config, options) === 'presence'
}

/** The measure in words, for a table that leaves the program without its
 *  buttons. Counting passages is what a table does unless it says otherwise. */
export function measureNote(measure: CrosstabMeasure): string | null {
  if (measure === 'references') return null
  return t(measure === 'presence' ? 'labiia.cases.count.notePresence' : 'labiia.cases.count.noteCases')
}
