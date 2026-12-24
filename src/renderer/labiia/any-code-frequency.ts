/**
 * "Any code" in Code Frequencies: how much of each document is coded at all,
 * with any of the researcher's codes. Where codes overlap, the text counts
 * once. It is measured exactly as one code is (characters, time of a
 * recording, area of an image or page, answers of a survey), by measuring a
 * code that stands for all of them.
 *
 * A PDF with marked text and marked areas is measured as the mean of the two,
 * and a recording falls back to its transcript when some coding has no time.
 * In those, all codes together could come out below one of them, so a
 * document is never given less than its most covered code.
 */
import type { AnalysisInitData } from '../models/types'
import { codeFrequencyInSource, columnScopedData } from '../components/Analysis/analysis-helpers'

const ANY = 'labiia:any-code'

const made = new WeakMap<AnalysisInitData, AnalysisInitData>()

function asOneCode(data: AnalysisInitData): AnalysisInitData {
  let out = made.get(data)
  if (out) return out
  const codes = new Set(data.codes.map((c) => c.guid))
  // Passages of no code stay: the size of a page or a recording that couldn't
  // be read is estimated from everything marked on it.
  const oneCode = (selections: AnalysisInitData['sourceSelections'][string]): AnalysisInitData['sourceSelections'][string] =>
    selections.map((s) => ({ ...s, codings: s.codings.some((c) => codes.has(c.codeGuid)) ? [{ guid: s.guid, codeGuid: ANY }] : [] }))
  const sourceSelections: AnalysisInitData['sourceSelections'] = {}
  for (const [guid, selections] of Object.entries(data.sourceSelections)) sourceSelections[guid] = oneCode(selections)
  out = { ...data, sourceSelections }
  // A document read only where cases speak is measured from its whole
  // passages, which must stand for the one code too.
  if (data.caseCuts) {
    out.caseCuts = Object.fromEntries(Object.entries(data.caseCuts).map(([guid, cut]) => [guid, { ...cut, selections: oneCode(cut.selections) }]))
  }
  made.set(data, out)
  return out
}

const types = new WeakMap<AnalysisInitData['sources'], Map<string, string | undefined>>()

function anyCodeInSource(all: AnalysisInitData, data: AnalysisInitData, guid: string): number {
  let value = codeFrequencyInSource(all, guid, ANY)
  let type = types.get(data.sources)
  if (!type) types.set(data.sources, (type = new Map(data.sources.map((s) => [s.guid, s.sourceType]))))
  const kind = type.get(guid)
  if (kind !== 'pdf' && kind !== 'audio' && kind !== 'video') return value
  const known = new Set(data.codes.map((c) => c.guid))
  const present = new Set((data.sourceSelections[guid] ?? []).flatMap((s) => s.codings.map((c) => c.codeGuid)))
  for (const code of present) {
    if (known.has(code)) value = Math.max(value, codeFrequencyInSource(data, guid, code))
  }
  return value
}

/** The percentage for each column of the table (the average of its documents). */
type Column = Parameters<typeof columnScopedData>[0][number] & { sourceGuids: string[] }

/** `scoped` when the columns' data has been worked out already. */
export function anyCodeRow(columns: Column[], data: AnalysisInitData, scoped = columnScopedData(columns, data)): number[] {
  return columns.map((column) => {
    if (column.sourceGuids.length === 0) return 0
    const own = scoped.get(column.id) || data
    const all = asOneCode(own)
    return column.sourceGuids.reduce((sum, g) => sum + anyCodeInSource(all, own, g), 0) / column.sourceGuids.length
  })
}
