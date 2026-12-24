/**
 * The one way a table leaves the program: Excel, Word or CSV, from the same
 * column definitions the screen uses. The columns passed in are the ones
 * written, in that order, so callers pass the visible ones.
 *
 * Excel and Word files are built by the backend; the CSV text is built here,
 * because its separator follows the interface's language.
 */
import { currentLanguage, formatNumber } from '../../i18n'
import type { CellValue, ColumnDef, ColumnKind } from './columns'

export type TableFormat = 'xlsx' | 'docx' | 'csv'
export type CsvDelimiter = ';' | ','

export interface TableExportOptions {
  /** The Word heading, the Excel sheet's name and, without `fileName`, the file's name. */
  title: string
  fileName?: string
  /** Without it, the one the interface's language expects (see defaultCsvDelimiter). */
  csvDelimiter?: CsvDelimiter
}

export interface ExportedTable {
  path: string
  /** What did not fit the format, already worded for the person. */
  warnings: string[]
}

export interface TableData {
  title: string
  columns: { header: string; kind: ColumnKind; long?: boolean; width?: number }[]
  rows: CellValue[][]
}

/** What the backend receives: the table for Excel and Word, the finished text for CSV. */
export interface TableExportRequest {
  format: TableFormat
  table: TableData | null
  csv: string | null
  defaultName: string
}

/** Spreadsheets in languages that write "3,5" expect columns split by ";". */
export function defaultCsvDelimiter(): CsvDelimiter {
  return new Intl.NumberFormat(currentLanguage()).format(1.5).includes(',') ? ';' : ','
}

/** Half a surrogate pair cannot cross to the backend, which reads UTF-8 only. */
const wellFormed = (text: string): string => text.replace(/\p{Surrogate}/gu, '\uFFFD')

function cell(value: CellValue): CellValue {
  if (typeof value === 'string') return wellFormed(value)
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function tableData<R>(rows: R[], columns: ColumnDef<R>[], title: string): TableData {
  return {
    title: wellFormed(title),
    columns: columns.map((c) => ({ header: wellFormed(c.header()), kind: c.kind, long: c.long, width: c.width })),
    rows: rows.map((row) => columns.map((c) => cell(c.get(row))))
  }
}

/**
 * The table as CSV: a byte-order mark (Excel needs it to read UTF-8), CRLF
 * lines, numbers with a decimal point and dates as they are (ISO), so other
 * programs read the same values in every language.
 */
export function tableCsv(table: TableData, delimiter: CsvDelimiter): string {
  const field = (value: CellValue): string => {
    if (value === null) return ''
    const text = String(value)
    return text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const line = (cells: CellValue[]): string => cells.map(field).join(delimiter)
  const lines = [line(table.columns.map((c) => c.header)), ...table.rows.map(line)]
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** Word is read, not computed with: numbers look as they do on screen. */
function localized(table: TableData): TableData {
  const number = (v: CellValue): CellValue =>
    typeof v === 'number' ? formatNumber(v, { useGrouping: false, maximumFractionDigits: 10 }) : v
  return { ...table, rows: table.rows.map((row) => row.map(number)) }
}

/** Asks where to save and writes the file; null when the person cancels. */
export async function exportTable<R>(
  rows: R[],
  columns: ColumnDef<R>[],
  format: TableFormat,
  opts: TableExportOptions
): Promise<ExportedTable | null> {
  const table = tableData(rows, columns, opts.title)
  const csv = format === 'csv'
  return window.api.labiiaExportTable({
    format,
    table: csv ? null : format === 'docx' ? localized(table) : table,
    csv: csv ? tableCsv(table, opts.csvDelimiter ?? defaultCsvDelimiter()) : null,
    defaultName: wellFormed(opts.fileName ?? opts.title)
  })
}
