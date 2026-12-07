/**
 * One file of an AI analysis, as AI Results shows it.
 *
 * - Markdown goes only through components/Markdown.tsx, the sanitised
 *   renderer: text written by the AI never becomes HTML any other way.
 * - `.jsonl` and `.csv` are tables, 200 rows a page; `.json` is indented.
 * - A file over 2 MB is shown in parts, as the backend reads it (`offset`),
 *   so a large file never has to fit in the window at once.
 * - `anonimizacao.json` maps the anonymised names back to the real ones: it
 *   is shown with a warning that it undoes the anonymisation and is never
 *   exported (it gets no Export).
 * - Export (Word, text or original) for the file shown: AiExportActions.tsx.
 * - A link in Markdown the AI wrote never takes the window away from the
 *   program (`guardAiLink`): web and mail links open outside, a `#` link
 *   stays in the page, a link to another file of the analysis opens it here,
 *   and any other link does nothing.
 */
import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Markdown } from '../../Markdown'
import type { AnalysisFile } from '../../../labiia/ai/ai-bridge'
import { FileExportActions } from './AiExportActions'

/** Files above this size are read in parts. */
export const LARGE_FILE_BYTES = 2 * 1024 * 1024
/** Characters the backend returns per part (workspace.rs `AI_READ_CHUNK`). */
export const READ_PART_CHARS = 60_000
/** Rows of a table per page. */
export const TABLE_PAGE_ROWS = 200

export type FileKind = 'markdown' | 'jsonl' | 'csv' | 'json' | 'text'

export function fileKind(path: string): FileKind {
  const name = path.toLowerCase()
  if (name.endsWith('.md') || name.endsWith('.markdown')) return 'markdown'
  if (name.endsWith('.jsonl')) return 'jsonl'
  if (name.endsWith('.csv')) return 'csv'
  if (name.endsWith('.json')) return 'json'
  return 'text'
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** Links the program's global handler opens outside, in the default browser or mail program. */
const EXTERNAL_LINK = /^(https?:|mailto:)/i

/**
 * The analysis file a relative link names, from the file it is in: `../`
 * and `./` resolved, a `#part` or `?query` dropped, `%` escapes decoded.
 * `null` for a link that leaves the analysis folder or names no file.
 */
export function linkedPath(from: string, href: string): string | null {
  const bare = href.split(/[?#]/)[0] ?? ''
  if (!bare || /^[a-z][a-z0-9+.-]*:/i.test(bare) || bare.startsWith('/') || bare.startsWith('\\')) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(bare)
  } catch {
    return null
  }
  const parts = from.split('/').slice(0, -1)
  for (const part of decoded.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(part)
  }
  return parts.length ? parts.join('/') : null
}

/**
 * Guards a click inside Markdown the AI wrote, from the file `from`. Web
 * and mail links are left to the program's global handler, which opens them
 * outside; a pure `#` link stays in the page. Any other link would load
 * another address in the program's own window and lose unsaved work, so it
 * is stopped; when it names a file of the same analysis, `open` shows it.
 */
export function guardAiLink(e: MouseEvent, from: string, open?: (path: string) => void): void {
  const a = (e.target as Element | null)?.closest?.('a[href]')
  if (!a) return
  const href = a.getAttribute('href') ?? ''
  if (EXTERNAL_LINK.test(href.trim())) return
  if (href.startsWith('#')) return
  e.preventDefault()
  const path = linkedPath(from, href.trim())
  if (path && open) open(path)
}

/** The anonymisation table, wherever it sits in the analysis. */
export function isAnonymizationTable(path: string): boolean {
  return baseName(path).toLowerCase() === 'anonimizacao.json'
}

export interface Table {
  columns: string[]
  rows: string[][]
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return ''
  return typeof v === 'string' ? v : JSON.stringify(v)
}

/** One row per line; an object line fills the columns by its keys, anything else goes in `value`. */
export function parseJsonl(text: string): Table {
  const columns: string[] = []
  const seen = new Set<string>()
  const records: Record<string, unknown>[] = []
  const add = (k: string) => {
    if (!seen.has(k)) {
      seen.add(k)
      columns.push(k)
    }
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      value = line
    }
    const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : { value }
    for (const k of Object.keys(record)) add(k)
    records.push(record)
  }
  return { columns, rows: records.map((r) => columns.map((c) => cell(r[c]))) }
}

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. The first row names the columns. */
export function parseCsv(text: string): Table {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  const [columns = [], ...body] = rows.filter((r) => r.some((f) => f !== ''))
  return { columns, rows: body }
}

function PagedTable({ table }: { table: Table }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(table.rows.length / TABLE_PAGE_ROWS))
  const shown = table.rows.slice(page * TABLE_PAGE_ROWS, (page + 1) * TABLE_PAGE_ROWS)
  return (
    <div className="labiia-ai-file-table">
      <div className="labiia-ai-file-pager">
        <span>{t('labiia.ai.results.rows', { from: table.rows.length ? page * TABLE_PAGE_ROWS + 1 : 0, to: page * TABLE_PAGE_ROWS + shown.length, total: table.rows.length })}</span>
        <button onClick={() => setPage((p) => p - 1)} disabled={page === 0}>{t('labiia.ai.results.previous')}</button>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= pages - 1}>{t('labiia.ai.results.next')}</button>
      </div>
      <div className="labiia-ai-file-table-scroll">
        <table>
          <thead>
            <tr>{table.columns.map((c, i) => <th key={i}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>{table.columns.map((_, j) => <td key={j}>{r[j] ?? ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** The text of a whole file, shown by its kind. */
export function FileBody({ path, text }: { path: string; text: string }) {
  const kind = fileKind(path)
  const table = useMemo(() => (kind === 'jsonl' ? parseJsonl(text) : kind === 'csv' ? parseCsv(text) : null), [kind, text])
  if (kind === 'markdown') return <Markdown className="labiia-ai-file-markdown" text={text} />
  if (table) return <PagedTable key={path} table={table} />
  return <pre className="labiia-ai-file-text">{kind === 'json' ? prettyJson(text) : text}</pre>
}

type Loaded = { state: 'loading' } | { state: 'failed' } | { state: 'whole'; text: string } | { state: 'part'; text: string; stack: number[]; total: number; next: number | null }

export function AiFileViewer({ runId, file, onOpenPath }: { runId: string; file: AnalysisFile; onOpenPath?: (path: string) => void }) {
  const { t } = useTranslation()
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const large = file.size > LARGE_FILE_BYTES

  // `stack` holds the offsets of the parts read so far, the shown one last:
  // Previous goes back to where the backend's parts started, and the part
  // number is how deep the reader is.
  const readPart = (stack: number[], alive: () => boolean = () => true) => {
    setLoaded({ state: 'loading' })
    window.api.ai
      .analysisRead(runId, file.path, stack[stack.length - 1])
      .then((c) => alive() && setLoaded({ state: 'part', text: c.text, stack, total: c.totalChars, next: c.nextOffset }))
      .catch(() => alive() && setLoaded({ state: 'failed' }))
  }

  useEffect(() => {
    let live = true
    const alive = () => live
    if (large) readPart([0], alive)
    else {
      setLoaded({ state: 'loading' })
      window.api.ai
        .analysisReadAll(runId, file.path)
        .then((text) => alive() && setLoaded({ state: 'whole', text }))
        .catch(() => alive() && setLoaded({ state: 'failed' }))
    }
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, file.path, file.size])

  return (
    <div className="labiia-ai-file" data-path={file.path} onClick={(e) => guardAiLink(e, file.path, onOpenPath)} onAuxClick={(e) => guardAiLink(e, file.path)}>
      <div className="labiia-ai-file-name">{file.path}</div>
      <FileExportActions runId={runId} path={file.path} />
      {isAnonymizationTable(file.path) && (
        <div className="labiia-ai-file-warning" role="note">{t('labiia.ai.results.anonymizationWarning')}</div>
      )}
      {loaded.state === 'loading' && <p className="labiia-ai-muted">{t('labiia.ai.results.loading')}</p>}
      {loaded.state === 'failed' && <p className="labiia-ai-muted">{t('labiia.ai.results.readFailed')}</p>}
      {loaded.state === 'whole' && <FileBody path={file.path} text={loaded.text} />}
      {loaded.state === 'part' && (
        <>
          <div className="labiia-ai-file-pager">
            <span>{t('labiia.ai.results.part', { n: loaded.stack.length, total: Math.max(loaded.stack.length + (loaded.next === null ? 0 : 1), Math.ceil(loaded.total / READ_PART_CHARS)) })}</span>
            <button onClick={() => readPart(loaded.stack.slice(0, -1))} disabled={loaded.stack.length <= 1}>{t('labiia.ai.results.previous')}</button>
            <button onClick={() => loaded.next !== null && readPart([...loaded.stack, loaded.next])} disabled={loaded.next === null}>{t('labiia.ai.results.next')}</button>
          </div>
          {fileKind(file.path) === 'markdown' ? <Markdown className="labiia-ai-file-markdown" text={loaded.text} /> : <pre className="labiia-ai-file-text">{loaded.text}</pre>}
        </>
      )}
    </div>
  )
}
