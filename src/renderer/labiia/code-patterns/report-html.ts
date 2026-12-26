/** A saved code patterns analysis, worked out again for a report. */
import { t } from '../../i18n'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import { displayValue } from '../tables/grid-model'
import { patternColumns, patternNotices, readPatterns } from './read'
import { settingsOf, type SavedPatternsConfig } from './settings'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function codePatternsReportHtml(config?: SavedPatternsConfig): string {
  const settings = settingsOf(config)
  const r = readPatterns(buildAnalysisInitData('code-patterns'), settings)
  if (r.chosen.length === 0) return `<div class="empty">${esc(t('reports.noCodes'))}</div>`
  if (r.found.patterns.length === 0) return `<div class="empty">${esc(t('labiia.patterns.nothing'))}</div>`
  const columns = patternColumns(settings, r)
  const num = (kind: string): string => (kind === 'number' ? ' class="num"' : '')
  const head = columns.map((c) => `<th${num(c.kind)}>${esc(c.header())}</th>`).join('')
  const body = r.found.patterns.map((p) => `<tr>${columns.map((c) => `<td${num(c.kind)}>${esc(displayValue(c.get(p), c.kind))}</td>`).join('')}</tr>`).join('')
  const codes = t('labiia.patterns.codesChosen', { names: r.chosen.map(r.nameOf).join(', ') })
  return `<p style="font-size:11px;color:#475569;margin:4px 0 8px">${esc([codes, ...patternNotices(settings, r)].join(' '))}</p><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}
