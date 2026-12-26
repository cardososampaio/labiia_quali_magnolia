/** The passages cited in a Framework Matrix, under its table in a report. */
import { escHtml } from '../../utils/pdf-export'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import type { FrameworkMatrixConfig } from '../../components/Analysis/framework-matrix-model'
import { t } from '../../i18n'
import { reportMask } from '../redaction/report'
import { citationRows, stateText, type CitationRow } from './rows'

export function citationsHtml(matrix: { guid: string; config: unknown }): string {
  const { rows = [], codeGuids = [], summaries = {} } = (matrix.config ?? {}) as Partial<FrameworkMatrixConfig>
  const cited = citationRows(buildAnalysisInitData('framework-matrix'), { rows, codeGuids, summaries }, matrix.guid, reportMask())
  if (cited.length === 0) return ''
  const cells = new Map<string, CitationRow[]>()
  for (const c of cited) {
    const key = `${c.group}\n${c.row}\n${c.codeGuid}`
    cells.set(key, [...(cells.get(key) ?? []), c])
  }
  const quote = (c: CitationRow): string => {
    const notes = [c.citation.note, stateText(c.state)].filter((x): x is string => !!x)
    return `<blockquote class="report-quote"><strong>${escHtml(t(`labiia.citations.roles.${c.citation.role}`))}:</strong> ${c.line.text ? `“${escHtml(c.line.text)}”` : escHtml(t('labiia.compare.noText'))}`
      + `<cite class="src">${escHtml(c.line.documentName)}</cite>${notes.map((n) => `<div>${escHtml(n)}</div>`).join('')}</blockquote>`
  }
  const blocks = [...cells.values()].map((list) =>
    `<div class="rr-record"><div class="rr-who">${escHtml([list[0].row, list[0].code].join(' · '))}</div>${list.map(quote).join('')}</div>`).join('')
  return `<div class="rr-evidence"><div class="rr-heading">${escHtml(t('labiia.citations.title'))}</div>${blocks}</div>`
}
