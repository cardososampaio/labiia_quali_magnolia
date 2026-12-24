/** Reading a spreadsheet or corpus: the file stays on the Rust side, which
 *  reads it as often as the reading options change. */
import { invoke } from '@tauri-apps/api/core'

export interface ReadOptions {
  delimiter?: string
  encoding?: string
  sheet?: number
}

export interface ReadTable {
  kind: 'delimited' | 'workbook' | 'iramuteq'
  rows: string[][]
  delimiter?: string
  encoding?: string
  sheets: string[]
  sheet: number
  textColumn?: number
  themeColumn?: number
}

export const readTable = (token: string, options: ReadOptions): Promise<ReadTable> =>
  invoke('labiia_sheet_read', { token, options })

export const releaseTable = (token: string): Promise<void> => invoke('labiia_sheet_release', { token })

/** The grid as comma-separated text, quoted only where needed. */
export function toCsv(rows: readonly string[][]): string {
  return rows.map((row) => row.map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')
}
