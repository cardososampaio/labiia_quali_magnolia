import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../../src/renderer/i18n'
import type { ColumnDef } from '../../src/renderer/labiia/tables/columns'
import {
  defaultCsvDelimiter, exportTable, tableCsv, tableData, type TableExportRequest
} from '../../src/renderer/labiia/tables/export'

interface Row { name: string | null; count: number | null; date: string | null }

const columns: ColumnDef<Row>[] = [
  { id: 'name', header: () => 'Documento', get: (r) => r.name, kind: 'text', defaultVisible: true, long: true },
  { id: 'count', header: () => 'Ocorrências', get: (r) => r.count, kind: 'number', defaultVisible: true },
  { id: 'date', header: () => 'Data', get: (r) => r.date, kind: 'date', defaultVisible: true, width: 90 }
]

const csv = (rows: Row[], delimiter: ';' | ','): string => tableCsv(tableData(rows, columns, 't'), delimiter)

async function sent(format: 'xlsx' | 'docx' | 'csv', rows: Row[], csvDelimiter?: ';' | ','): Promise<TableExportRequest> {
  const labiiaExportTable = vi.fn(async (_: TableExportRequest) => null)
  vi.stubGlobal('window', { api: { labiiaExportTable } })
  await exportTable(rows, columns, format, { title: 'Trechos', csvDelimiter })
  return labiiaExportTable.mock.calls[0][0]
}

afterEach(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

describe('CSV of a table', () => {
  it('splits columns by ";" where the comma is the decimal separator, and by "," in English', async () => {
    for (const [language, delimiter] of [['pt-BR', ';'], ['es', ';'], ['en', ',']] as const) {
      await i18n.changeLanguage(language)
      expect(defaultCsvDelimiter()).toBe(delimiter)
      const request = await sent('csv', [{ name: 'a', count: 3.14, date: '2026-03' }])
      expect(request.csv).toContain(`a${delimiter}3.14${delimiter}2026-03\r\n`)
    }
  })

  it('lets the person choose the other separator', async () => {
    await i18n.changeLanguage('pt-BR')
    const request = await sent('csv', [{ name: 'a', count: 1, date: null }], ',')
    expect(request.csv).toContain('a,1,\r\n')
  })

  it('quotes a field with the separator, quotes or a line break, and only then', () => {
    const rows: Row[] = [
      { name: 'um; dois', count: null, date: null },
      { name: 'disse "sim"', count: null, date: null },
      { name: 'linha\numa', count: null, date: null },
      { name: 'linha\r\nduas', count: null, date: null },
      { name: 'um, dois', count: null, date: null }
    ]
    expect(csv(rows, ';').split(';;\r\n').slice(0, -1).map((l) => l.replace(/^.*Data\r\n/, ''))).toEqual(
      ['"um; dois"', '"disse ""sim"""', '"linha\numa"', '"linha\r\nduas"', 'um, dois']
    )
    expect(csv(rows, ',')).toContain('"um, dois",,\r\n')
    expect(csv(rows, ',')).toContain('um; dois,,\r\n')
  })

  it('starts with exactly one byte-order mark and ends every line with CRLF', () => {
    const text = csv([{ name: 'ação', count: 0, date: '2026-03-09' }], ';')
    expect(text).toBe('\uFEFFDocumento;Ocorrências;Data\r\nação;0;2026-03-09\r\n')
    expect(text.match(/\uFEFF/g)).toHaveLength(1)
  })

  it('leaves empty what has no value and keeps text as the person wrote it', () => {
    const text = csv([{ name: '=1+1', count: Number.NaN, date: null }], ';')
    expect(text).toContain('\r\n=1+1;;\r\n')
  })
})

describe('what is sent to be saved', () => {
  it('sends Excel the values with their types and the columns as described', async () => {
    const request = await sent('xlsx', [{ name: 'a', count: 2.5, date: '2026-03-09' }])
    expect(request.csv).toBeNull()
    expect(request.defaultName).toBe('Trechos')
    expect(request.table?.rows).toEqual([['a', 2.5, '2026-03-09']])
    expect(request.table?.columns[0]).toMatchObject({ header: 'Documento', kind: 'text', long: true })
  })

  it('writes numbers for Word as the interface does, leaving dates alone', async () => {
    await i18n.changeLanguage('pt-BR')
    const request = await sent('docx', [{ name: 'a', count: 1234.5, date: '2026-03-09' }])
    expect(request.table?.rows).toEqual([['a', '1234,5', '2026-03-09']])
  })

  it('does not send half characters, which the backend cannot read', async () => {
    const request = await sent('xlsx', [{ name: 'a\uD834b 𝄞', count: null, date: null }])
    expect(request.table?.rows[0][0]).toBe('a\uFFFDb 𝄞')
  })

  it('sends only the finished text for CSV', async () => {
    const request = await sent('csv', [{ name: 'a', count: 1, date: null }])
    expect(request.table).toBeNull()
    expect(request.format).toBe('csv')
  })
})
