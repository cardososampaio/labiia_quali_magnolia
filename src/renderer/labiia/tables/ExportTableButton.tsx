/**
 * "Export ▾": Excel, Word or CSV for whatever table `getTable` describes at
 * the moment of choosing. The menu is the ribbon's (arrows, Home, End and
 * Escape work), and the CSV separator can be changed in it.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon, faCheck, faChevronDown } from '../../components/Icon'
import { t } from '../../i18n'
import { reportExportFailure } from '../../utils/report-export-failure'
import type { ColumnDef } from './columns'
import { askMask, type MaskChoice } from '../redaction/ask'
import { maskTable } from '../redaction/table'
import { defaultCsvDelimiter, exportTable, type CsvDelimiter, type TableFormat } from './export'

export interface ExportableTable<R> {
  rows: R[]
  /** The columns to write, in order. */
  columns: ColumnDef<R>[]
  title: string
  fileName?: string
}

export interface ExportTableButtonProps<R> {
  /** With a mask, what only the caller can cut at its place is cut by it; the
   *  button masks the passages' rows and every text of the table itself. */
  getTable: (mask: MaskChoice) => ExportableTable<R>
  disabled?: boolean
  /** The button's class; "secondary" like the other toolbar buttons by default. */
  className?: string
}

/** The separator the person picked, kept while the window is open. */
let chosenDelimiter: CsvDelimiter | null = null

export function ExportTableButton<R>({ getTable, disabled, className = 'secondary' }: ExportTableButtonProps<R>): JSX.Element {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [delimiter, setDelimiter] = useState<CsvDelimiter>(() => chosenDelimiter ?? defaultCsvDelimiter())
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = pos !== null

  const close = (refocus = false): void => {
    setPos(null)
    if (refocus) buttonRef.current?.focus()
  }

  const toggle = (): void => {
    if (open) { close(); return }
    const r = buttonRef.current!.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 268))
    // Above the button when it sits too low for the menu to fit under it.
    setPos(r.bottom + 260 > window.innerHeight && r.top > 260
      ? { left, bottom: window.innerHeight - r.top + 4 }
      : { left, top: r.bottom + 4 })
    setDelimiter(chosenDelimiter ?? defaultCsvDelimiter())
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close()
    }
    // Captured, so Escape closes the menu and not the dialog around it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return }
      if (e.key === 'Tab') { close(true); return }
      const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
      const at = items.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'ArrowDown' ? at + 1
        : e.key === 'ArrowUp' ? at - 1
          : e.key === 'Home' ? 0
            : e.key === 'End' ? items.length - 1
              : null
      if (next === null || !items.length) return
      e.preventDefault()
      e.stopPropagation()
      items[(next + items.length) % items.length].focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus())
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const run = async (format: TableFormat): Promise<void> => {
    close(true)
    // A working file: whole unless the person asks otherwise.
    const mask = await askMask(false)
    if (mask === undefined) return
    setBusy(true)
    try {
      // Lets "Exporting…" paint before a large table is put together.
      await new Promise((resolve) => setTimeout(resolve, 0))
      const table = getTable(mask)
      const { rows, columns, title, fileName } = mask ? maskTable(mask, table) : table
      const saved = await exportTable(rows, columns, format, { title, fileName, csvDelimiter: delimiter })
      if (saved?.warnings.length) await window.api.showMessage(saved.warnings.join('\n\n'), 'warning')
    } catch (err) {
      reportExportFailure(err)
    } finally {
      setBusy(false)
    }
  }

  const formats: { id: TableFormat; label: string; hint: string }[] = [
    { id: 'xlsx', label: 'Excel (.xlsx)', hint: t('labiia.tables.excelHint') },
    { id: 'docx', label: 'Word (.docx)', hint: t('labiia.tables.wordHint') },
    { id: 'csv', label: 'CSV (.csv)', hint: t('labiia.tables.csvHint') }
  ]

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        // While it exports it keeps the keyboard (a disabled button would drop
        // it to the page, behind whatever window it is in) and ignores clicks.
        aria-busy={busy}
        aria-disabled={busy || undefined}
        disabled={disabled}
        onClick={busy ? undefined : toggle}
      >
        {busy ? t('labiia.tables.exporting') : t('common.export')}{' '}
        <Icon icon={faChevronDown} style={{ fontSize: 10 }} />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          className="ribbon-menu"
          role="menu"
          aria-label={t('common.export')}
          style={{ ...pos, width: 260, zIndex: 10000 }}
        >
          {formats.map((f) => (
            <button key={f.id} type="button" role="menuitem" className="ribbon-menu-item" onClick={() => void run(f.id)}>
              <span className="ribbon-menu-text">
                <span className="ribbon-menu-label">{f.label}</span>
                <span className="ribbon-menu-hint">{f.hint}</span>
              </span>
            </button>
          ))}
          <div role="group" aria-label={t('labiia.tables.separator')}>
            <div className="ribbon-menu-empty ribbon-menu-separated" aria-hidden="true">{t('labiia.tables.separator')}</div>
            {([';', ','] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="menuitemradio"
                aria-checked={delimiter === d}
                className="ribbon-menu-item"
                onClick={() => { chosenDelimiter = d; setDelimiter(d) }}
              >
                <Icon icon={faCheck} className="ribbon-menu-icon" style={{ visibility: delimiter === d ? 'visible' : 'hidden' }} />
                <span className="ribbon-menu-label">{t(d === ';' ? 'labiia.tables.semicolon' : 'labiia.tables.comma')}</span>
              </button>
            ))}
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
