/** A saved dictionary analysis, counted again for a report. */
import { formatNumber, t } from '../../i18n'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import { displayValue } from '../tables/grid-model'
import { configOf, type SavedDictionaryConfig } from './config'
import { readDocuments } from './reading'
import { matrixRows, runDictionary } from './run'
import { matrixColumns } from './tables'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function dictionaryReportHtml(saved?: SavedDictionaryConfig): string {
  const config = configOf(saved)
  const reading = readDocuments(buildAnalysisInitData('dictionary'), config.docFilter, config)
  const result = runDictionary(reading, config.dictionary, config.options)
  if (!result.categories.length || !result.units.length) return `<div class="empty">${esc(t('labiia.dictionary.nothing'))}</div>`
  const excluded = result.occurrences.filter((o) => config.decisions[o.key] === 'excluded').length
  const columns = matrixColumns(result, config.measure, excluded > 0)
  const head = columns.map((c) => `<th${c.kind === 'number' ? ' class="num"' : ''}>${esc(c.header())}</th>`).join('')
  const body = matrixRows(result, config.decisions)
    .map((row) => `<tr>${columns.map((c) => `<td${c.kind === 'number' ? ' class="num"' : ''}>${esc(displayValue(c.get(row), c.kind))}</td>`).join('')}</tr>`)
    .join('')
  const note = [
    `${t('labiia.dictionary.measure.title')}: ${t(`labiia.dictionary.measure.${config.measure}`)}.`,
    excluded ? t('labiia.dictionary.reportExcluded', { count: excluded, total: formatNumber(result.occurrences.length) }) : ''
  ].filter(Boolean).join(' ')
  return `<p style="font-size:11px;color:#475569;margin:4px 0 8px">${esc(note)}</p><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}
