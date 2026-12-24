/** A saved "new codes per document" analysis, drawn again for a report. */
import { applySurveyCellScope, filteredSourcesOf } from '../../components/Analysis/analysis-helpers'
import { documentFilterFromConfig } from '../../components/Analysis/documents-filter'
import { currentLanguage, t } from '../../i18n'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import { displayValue } from '../tables/grid-model'
import { buildNewCodesSvg, PRINT_COLORS } from './chart'
import { chartWords, newCodesColumns } from './columns'
import { computeNewCodes } from './model'
import type { SavedNewCodesConfig } from './NewCodesTab'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function newCodesReportHtml(config?: SavedNewCodesConfig): string {
  const filter = documentFilterFromConfig(config)
  const data = buildAnalysisInitData('new-codes')
  const scoped = applySurveyCellScope(data, filter)
  const result = computeNewCodes(scoped, filteredSourcesOf(data, filter), currentLanguage())
  if (!result.rows.length) return `<div class="empty">${esc(t('labiia.newCodes.nothing'))}</div>`
  const columns = newCodesColumns()
  const head = columns.map((c) => `<th${c.kind === 'number' ? ' class="num"' : ''}>${esc(c.header())}</th>`).join('')
  const body = result.rows
    .map((row) => `<tr>${columns.map((c) => `<td${c.kind === 'number' ? ' class="num"' : ''}>${esc(displayValue(c.get(row), c.kind))}</td>`).join('')}</tr>`)
    .join('')
  const note = [t('labiia.newCodes.notSaturation'), result.undatedDocuments ? t('labiia.newCodes.undatedNotice', { count: result.undatedDocuments }) : '']
    .filter(Boolean)
    .join(' ')
  return `<p style="font-size:11px;color:#475569;margin:4px 0 8px">${esc(note)}</p><div class="report-map">${buildNewCodesSvg(result, PRINT_COLORS, chartWords())}</div><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}
