/**
 * The report's table of records: one record type, a record on each row with
 * whom it is about and what its fields say and, if asked, the passages each
 * row rests on. Like the rest of the report it is built from the project as
 * it is at that moment.
 */
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { escHtml } from '../../utils/pdf-export'
import { generateGuid } from '../../utils/guid'
import { i18n, t } from '../../i18n'
import { showValue } from '../../labiia/records/field-values'
import { recordRows, type RecordRow } from '../../labiia/records/records-table-model'
import { labiiaData } from '../../labiia/state/store'
import { systemCodes } from '../../labiia/system-codes'
import type { RecordType } from '../../labiia/state/model'
import type { ReportItem } from './report-export'
import { reportMask } from '../../labiia/redaction/report' // labiia_quali
import { maskRecordRows } from '../../labiia/redaction/table' // labiia_quali

export const newRecordTableItem = (typeGuid: string): ReportItem => ({ id: generateGuid(), kind: 'record-table', typeGuid })

/** A record type dropped on the report: `{ typeGuid, name }`. */
export function recordTypeDrop(raw: string): ReportItem[] {
  try {
    const { typeGuid } = JSON.parse(raw) as { typeGuid?: unknown }
    return typeof typeGuid === 'string' && typeGuid ? [newRecordTableItem(typeGuid)] : []
  } catch {
    return []
  }
}

const typeOf = (guid: string): RecordType | undefined => labiiaData().recordTypes.find((x) => x.guid === guid)

export function recordTableLabel(typeGuid: string): string {
  return typeOf(typeGuid)?.name ?? t('labiia.records.report.deletedType')
}

function rowsOf(type: RecordType): RecordRow[] {
  const documents = useDocumentStore.getState()
  const tags = useTagStore.getState()
  const rows = recordRows(type, labiiaData().records, {
    sources: documents.sources, sourceContents: documents.sourceContents,
    cases: systemCodes('cases', useCodeStore.getState().codes), tags: tags.tags, categories: tags.categories
  })
  const collator = new Intl.Collator(i18n.language, { numeric: true, sensitivity: 'base' })
  // By whom they are about, as the records panel lists them; nobody goes last.
  return rows.sort((a, b) => (a.about ? 0 : 1) - (b.about ? 0 : 1) || collator.compare(a.about, b.about))
}

function evidenceHtml(rows: RecordRow[]): string {
  const blocks = rows.flatMap((row, i) => {
    const passages = row.passages()
    if (passages.length === 0) return []
    const quotes = passages.map((p) =>
      `<blockquote class="report-quote">${p.text ? `“${escHtml(p.text)}”` : ''}<cite class="src">${escHtml(p.documentName)}</cite></blockquote>`).join('')
    return [`<div class="rr-record"><div class="rr-who">${i + 1}. ${escHtml(row.about || row.document)}</div>${quotes}</div>`]
  }).join('')
  return blocks ? `<div class="rr-evidence"><div class="rr-heading">${escHtml(t('labiia.records.table.col.evidence'))}</div>${blocks}</div>` : ''
}

export function renderRecordTableHtml(typeGuid: string, withEvidence: boolean, anchor: string, prefix: string): string {
  const type = typeOf(typeGuid)
  const kind = t('labiia.records.report.kind')
  const block = (head: string, body: string): string =>
    `<div class="report-block report-records" id="${anchor}"><div class="report-item-head">${prefix}${escHtml(head)}</div>${body}</div>`
  if (!type) return block(kind, `<div class="empty">${escHtml(t('labiia.records.report.deletedType'))}</div>`)
  const head = t('reports.headWith', { kind, name: type.name })
  const mask = reportMask() // labiia_quali
  const rows = mask ? maskRecordRows(mask, rowsOf(type)) : rowsOf(type)
  if (rows.length === 0) return block(head, `<div class="empty">${escHtml(t('labiia.records.table.empty'))}</div>`)
  // The numbers are what ties the passages below to their rows.
  const numbered = withEvidence && rows.some((r) => r.record.evidence.length > 0)
  const header = [...(numbered ? ['#'] : []), t('labiia.records.table.col.about'), ...type.fields.map((f) => f.name)]
  const body = rows.map((row, i) => {
    const cells = [...(numbered ? [String(i + 1)] : []), row.about, ...type.fields.map((f) => showValue(f, row.record.values[f.guid], i18n.language))]
    return `<tr>${cells.map((c) => `<td>${escHtml(c)}</td>`).join('')}</tr>`
  }).join('')
  const table = `<div class="report-wide"><table class="report-table report-records-table"><thead><tr>${header.map((h) => `<th>${escHtml(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
  return block(head, table + (numbered ? evidenceHtml(rows) : ''))
}

export const REPORT_RECORDS_CSS = `
  /* A long table flows from page to page, its headings repeated. */
  .report-records { break-inside: auto; page-break-inside: auto; }
  table.report-records-table tr { break-inside: avoid; page-break-inside: avoid; }
  table.report-records-table th, table.report-records-table td { text-align: start; vertical-align: top; white-space: pre-wrap; unicode-bidi: plaintext; }
  table.report-records-table td { min-width: 40px; }
  .rr-evidence { margin-top: 8px; }
  .rr-heading { font-size: 11px; font-weight: 600; color: #333; margin-bottom: 4px; }
  .rr-record { margin-bottom: 8px; }
  .rr-record .report-quote { font-size: 10.5px; margin-top: 3px; white-space: pre-wrap; break-inside: avoid; page-break-inside: avoid; }
  .rr-who { font-size: 10.5px; font-weight: 600; break-after: avoid; page-break-after: avoid; }
`
