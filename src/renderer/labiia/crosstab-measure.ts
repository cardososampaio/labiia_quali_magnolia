/**
 * What the cells of Codes in Documents count. It is part of the saved
 * analysis, so a table read as presence is presence again when it is opened,
 * and in the report.
 */
export type CrosstabMeasure = 'references' | 'presence'

/** An analysis saved without a measure counts references, as it always did. */
export function measureOf(config: { measure?: unknown } | undefined): CrosstabMeasure {
  return config?.measure === 'presence' ? 'presence' : 'references'
}

/** Whether a report shows the table as presence: the choice made on the
 *  report's item, when there is one, or else the analysis's own. */
export function reportAsPresence(config: { measure?: unknown } | undefined, options: { binary?: boolean }): boolean {
  return options.binary ?? measureOf(config) === 'presence'
}
