/**
 * The Records panel: the record types of the project and, under each, its
 * records, by whom they are about. Where records are made, opened, merged and
 * deleted, and where the types are changed.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { Code } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useCheckoutLockedBy, useProjectStore } from '../../stores/project-store'
import { useClampedMenuPosition } from '../../utils/use-clamped-menu-position'
import { Icon, faChevronDown, faChevronRight, faFileAlt, faMagnifyingGlass, faPlus, faSparkles, faTable, faXmark } from '../../components/Icon'
import { editRefused } from '../state/edit'
import type { ExtractionRecord, RecordType, SubjectRef } from '../state/model'
import { useLabiiaState } from '../state/store'
import { systemCodes } from '../system-codes'
import { useWindowedRows, ROW_BOX } from '../windowed-rows'
import { panelRows, RECORDS_DRAG_TYPE, RECORD_TYPE_DRAG_TYPE, summaryOf, type PanelRow } from './records-panel-model'
import { openNewRecord, openRecord, openRecordTypes, openRecordsTable, useRecordsUi } from './records-store'
import { DeleteRecordsDialog, DeleteTypeDialog, MergeRecordsDialog } from './RecordsDialogs'
import { ToCharacteristicDialog } from './ToCharacteristicDialog'
import { createSubjectNames } from './subject-names'
import { FillDialog, type FillRequest } from '../../components/AI/FillDialog'
import './records.css'

const ROW_HEIGHT = 36
const rowId = (key: string): string => `labiia-record-row-${key}`
const NO_CODES: Code[] = []
const HALF = 10

type PanelDialog =
  | { kind: 'delete'; guids: string[] }
  | { kind: 'delete-type'; typeGuid: string }
  | { kind: 'merge'; guids: string[]; into: string }
  | { kind: 'copy'; typeGuid: string; recordGuid?: string }

/** What was folded away stays so while the program is open. */
let folded: ReadonlySet<string> = new Set()

/** Whom a record is about, in words; says so when the subject is gone. */
export function useRecordNames(): (about: SubjectRef | undefined) => string {
  const { t } = useTranslation()
  const sources = useDocumentStore((s) => s.sources)
  const cases = useCodeStore((s) => {
    const found = systemCodes('cases', s.codes)
    return found.length > 0 ? found : NO_CODES
  })
  return useMemo(() => {
    const names = createSubjectNames(sources, cases)
    return (about) => (about ? names(about) ?? t('labiia.records.about.gone') : '')
  }, [sources, cases, t])
}

function draggedGuids(data: DataTransfer): string[] {
  try {
    const parsed: unknown = JSON.parse(data.getData(RECORDS_DRAG_TYPE))
    return Array.isArray(parsed) ? parsed.filter((g): g is string => typeof g === 'string') : []
  } catch {
    return []
  }
}

export function RecordsPanel({ onClose }: { onClose?: () => void }) {
  const { t, i18n } = useTranslation()
  const types = useLabiiaState((s) => s.data.recordTypes)
  const records = useLabiiaState((s) => s.data.records)
  const codes = useCodeStore((s) => s.codes)
  const viewed = useDocumentStore((s) => s.viewedDocumentGuid)
  const nameAbout = useRecordNames()
  const lockedBy = useCheckoutLockedBy()
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const readOnly = !!lockedBy || newerFormat
  const reveal = useRecordsUi((s) => s.reveal)
  const opened = useRecordsUi((s) => (s.form?.kind === 'edit' ? s.form.recordGuid : null))

  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [aiFill, setAiFill] = useState<FillRequest | null>(null) // labiia_quali: "Fill with AI"
  const [thisDocument, setThisDocument] = useState(false)
  const [collapsed, setCollapsed] = useState(folded)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [cursorKey, setCursor] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; key: string | null; guids: string[] } | null>(null)
  const [dialog, setDialog] = useState<PanelDialog | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const [scrollAsked, setScroll] = useState(0)
  const anchor = useRef<string | null>(null)
  const list = useRef<HTMLDivElement>(null)

  const colours = useMemo(() => {
    const all = new Map<string, string>()
    const walk = (list: readonly Code[]): void => list.forEach((c) => { all.set(c.guid, c.color ?? ''); walk(c.children) })
    walk(codes)
    return new Map(types.map((type) => [type.guid, all.get(type.codeGuid) || '#888']))
  }, [codes, types])

  const rows = useMemo(
    () => panelRows(types, records, { search, documentGuid: thisDocument ? viewed : null, collapsed, nameOf: nameAbout, language: i18n.language }),
    [types, records, search, thisDocument, viewed, collapsed, nameAbout, i18n.language]
  )
  const positions = useMemo(() => new Map(rows.map((r, i) => [r.key, i])), [rows])
  const windowed = useWindowedRows(rows.length, ROW_HEIGHT)

  // Actions never reach records the search or the filter keeps out of sight.
  const chosen = useMemo(
    () => rows.flatMap((r) => (r.kind === 'record' && selected.has(r.key) ? [r] : [])),
    [rows, selected]
  )
  const chosenGuids = chosen.map((r) => r.key)
  const sameType = chosen.length > 1 && chosen.every((r) => r.type.guid === chosen[0].type.guid)
  const cursor = cursorKey && positions.has(cursorKey) ? cursorKey : chosenGuids[0] ?? rows[0]?.key ?? null
  const rowAt = (key: string | null): PanelRow | undefined => (key ? rows[positions.get(key) ?? -1] : undefined)

  /** What a record is called: whom it is about, or its first answer. */
  const nameOf = useCallback((record: ExtractionRecord): string => {
    const type = types.find((x) => x.guid === record.typeGuid)
    return nameAbout(record.about) || (type && summaryOf(record, type, i18n.language)) || t('labiia.records.about.nobody')
  }, [types, nameAbout, i18n.language, t])

  const fold = (typeGuid: string, shut?: boolean): void => {
    setCollapsed((was) => {
      const next = new Set(was)
      if (shut ?? !next.has(typeGuid)) next.add(typeGuid)
      else next.delete(typeGuid)
      folded = next
      return next
    })
  }

  const select = (guids: Iterable<string>): void => setSelected(new Set(guids))
  const range = (from: string, to: string): string[] => {
    const a = positions.get(from) ?? positions.get(to)!
    const b = positions.get(to)!
    return rows.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap((r) => (r.kind === 'record' ? [r.key] : []))
  }

  const pick = (row: PanelRow, keys: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): void => {
    setCursor(row.key)
    if (row.kind === 'type') return
    if (keys.shiftKey && anchor.current) return select([...selected, ...range(anchor.current, row.key)])
    anchor.current = row.key
    if (!keys.ctrlKey && !keys.metaKey) return select([row.key])
    const next = new Set(selected)
    if (!next.delete(row.key)) next.add(row.key)
    setSelected(next)
  }

  // A record made or asked for elsewhere comes into view.
  useEffect(() => {
    if (!reveal) return
    const record = records.find((r) => r.guid === reveal.guid)
    if (!record) return
    setSearch('')
    setThisDocument(false)
    fold(record.typeGuid, false)
    anchor.current = record.guid
    select([record.guid])
    setCursor(record.guid)
    setScroll((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [reveal])

  useEffect(() => {
    if (!scrollAsked || !cursor) return
    const row = document.getElementById(rowId(cursor))
    if (row) row.scrollIntoView?.({ block: 'nearest' })
    else windowed.scrollTo(positions.get(cursor) ?? -1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [scrollAsked])

  // ── Actions ──────────────────────────────────────────────────────────

  const askDelete = (guids: string[]): void => {
    if (guids.length && !editRefused()) setDialog({ kind: 'delete', guids })
  }
  const askDeleteType = (typeGuid: string): void => {
    if (!editRefused()) setDialog({ kind: 'delete-type', typeGuid })
  }
  const askMerge = (guids: string[], into: string): void => {
    const all = records.filter((r) => guids.includes(r.guid))
    if (all.length < 2 || all.some((r) => r.typeGuid !== all[0].typeGuid) || editRefused()) return
    setDialog({ kind: 'merge', guids: all.map((r) => r.guid), into })
  }
  /** The one with most evidence stays, unless said otherwise. */
  const fullest = (guids: string[]): string => {
    const passages = new Map(records.map((r) => [r.guid, r.evidence.length]))
    return guids.reduce((best, g) => ((passages.get(g) ?? 0) > (passages.get(best) ?? 0) ? g : best))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.target !== e.currentTarget && (e.target as Element).getAttribute('role') !== 'treeitem') return
    const row = rowAt(cursor)
    if (!row) return
    const at = positions.get(row.key)!
    const act = (fn: () => void): void => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    const go = (to: number): void => act(() => {
      const next = rows[Math.min(Math.max(to, 0), rows.length - 1)]
      setCursor(next.key)
      setScroll((n) => n + 1)
      if (e.shiftKey && next.kind === 'record') {
        anchor.current ??= row.kind === 'record' ? row.key : next.key
        select([...selected, ...range(anchor.current, next.key)])
      }
    })
    const targets = row.kind === 'record' && selected.has(row.key) ? chosenGuids : row.kind === 'record' ? [row.key] : []
    switch (e.key) {
      case 'ArrowDown': return go(at + 1)
      case 'ArrowUp': return go(at - 1)
      case 'PageDown': return go(at + HALF)
      case 'PageUp': return go(at - HALF)
      case 'Home': return go(0)
      case 'End': return go(rows.length - 1)
      case 'ArrowRight':
        if (row.kind !== 'type') return
        return row.expanded ? go(at + 1) : act(() => fold(row.key, false))
      case 'ArrowLeft':
        if (row.kind === 'record') return go(positions.get(row.type.guid) ?? at)
        return act(() => fold(row.key, true))
      case ' ': return act(() => (row.kind === 'type' ? fold(row.key) : pick(row, { shiftKey: e.shiftKey, ctrlKey: true, metaKey: false })))
      case 'Enter': return act(() => (row.kind === 'type' ? fold(row.key) : openRecord(row.key)))
      case 'F2': return act(() => openRecordTypes(row.type.guid))
      case 'Delete':
      case 'Backspace': return act(() => (row.kind === 'type' ? askDeleteType(row.key) : askDelete(targets)))
      case 'Escape': return act(() => select([]))
      default:
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
          act(() => select(rows.flatMap((r) => (r.kind === 'record' ? [r.key] : []))))
        }
    }
  }

  /** The menu of a record acts on the whole selection when it is in it. */
  const openMenu = (row: PanelRow, x: number, y: number): void => {
    setCursor(row.key)
    if (row.kind === 'type') return setMenu({ x, y, key: row.key, guids: [] })
    const inSelection = selected.has(row.key)
    if (!inSelection) {
      anchor.current = row.key
      select([row.key])
    }
    setMenu({ x, y, key: row.key, guids: inSelection ? chosenGuids : [row.key] })
  }

  useEffect(() => {
    if (!menu) return
    const outside = (e: Event) => {
      if (!(e.target as HTMLElement).closest('.context-menu')) setMenu(null)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [menu])

  // ── Dragging ─────────────────────────────────────────────────────────

  const dragStart = (row: PanelRow, e: DragEvent): void => {
    if (row.kind === 'type') {
      e.dataTransfer.setData(RECORD_TYPE_DRAG_TYPE, JSON.stringify({ typeGuid: row.key, name: row.type.name }))
    } else {
      const guids = selected.has(row.key) ? chosenGuids : [row.key]
      if (!selected.has(row.key)) {
        anchor.current = row.key
        select([row.key])
        setCursor(row.key)
      }
      e.dataTransfer.setData(RECORDS_DRAG_TYPE, JSON.stringify(guids))
    }
    e.dataTransfer.effectAllowed = 'copyMove'
  }

  const drop = (target: PanelRow, e: DragEvent): void => {
    setDragOver(null)
    if (target.kind !== 'record' || !e.dataTransfer.types.includes(RECORDS_DRAG_TYPE)) return
    e.preventDefault()
    const others = draggedGuids(e.dataTransfer).filter((g) => g !== target.key)
    if (others.length) askMerge([target.key, ...others], target.key)
  }

  // ── Drawing ──────────────────────────────────────────────────────────

  const newLabel = t('labiia.records.panel.new')
  const searchLabel = t('labiia.records.panel.search')
  const tableLabel = t('labiia.records.panel.table')
  const documentLabel = t('labiia.records.panel.thisDocument')

  return (
    <div className="panel labiia-records" data-keeps-selection>
      <div className="panel-header">
        {searchOpen ? (
          <input
            type="text"
            className="labiia-records-search"
            value={search}
            autoFocus
            aria-label={searchLabel}
            placeholder={searchLabel}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setSearchOpen(false); setSearch('') } }}
          />
        ) : (
          <span style={{ flex: 1 }}>{t('labiia.records.title')}</span>
        )}
        {types.length > 0 && (
          <>
            <button
              className="panel-header-search"
              onClick={() => { setSearchOpen(!searchOpen); setSearch('') }}
              title={searchOpen ? t('common.closeSearch') : searchLabel}
              aria-label={searchOpen ? t('common.closeSearch') : searchLabel}
            >
              <Icon icon={searchOpen ? faXmark : faMagnifyingGlass} />
            </button>
            <button
              className={`panel-header-search${thisDocument ? ' labiia-records-on' : ''}`}
              aria-pressed={thisDocument}
              onClick={() => setThisDocument((v) => !v)}
              title={documentLabel}
              aria-label={documentLabel}
            >
              <Icon icon={faFileAlt} />
            </button>
            <button
              className="panel-header-popout"
              onClick={() => openRecordsTable(rowAt(cursor)?.type.guid)}
              title={tableLabel}
              aria-label={tableLabel}
            >
              <Icon icon={faTable} />
            </button>
          </>
        )}
        {types.length > 0 && (
          <button className="panel-header-popout" disabled={readOnly} onClick={() => setAiFill({ kind: 'records' })} title={t('labiia.ai.fill.open')} aria-label={t('labiia.ai.fill.open')}>
            <Icon icon={faSparkles} />
          </button>
        )}
        <button
          className="panel-header-add"
          disabled={readOnly}
          aria-haspopup="menu"
          onMouseDown={(e) => e.preventDefault()} // keeps the passage selected
          onClick={(e) => {
            const at = e.currentTarget.getBoundingClientRect()
            setMenu({ x: at.left, y: at.bottom, key: null, guids: [] })
          }}
          title={newLabel}
          aria-label={newLabel}
        >
          <Icon icon={faPlus} />
        </button>
        {onClose && <button className="panel-header-close" onClick={onClose} title={t('panel.close')} aria-label={t('panel.close')}><Icon icon={faXmark} /></button>}
      </div>

      {aiFill && <FillDialog request={aiFill} onClose={() => setAiFill(null)} />}
      {readOnly && <p className="labiia-records-message">{t('labiia.records.readOnly')}</p>}

      <div className="panel-content">
        {types.length === 0 ? (
          <div className="empty-state labiia-records-empty">
            <p>{t('labiia.records.panel.emptyText')}</p>
            <button type="button" disabled={readOnly} onClick={() => openRecordTypes()}>{t('labiia.records.type.new')}</button>
          </div>
        ) : (
          <>
            {rows.length === 0 && <p className="labiia-records-message">{t(search.trim() ? 'labiia.records.panel.noMatch' : 'labiia.records.panel.noneHere')}</p>}
            <div
              ref={list}
              role="tree"
              aria-multiselectable="true"
              aria-label={t('labiia.records.title')}
              aria-activedescendant={cursor ? rowId(cursor) : undefined}
              tabIndex={0}
              className="labiia-records-list"
              onKeyDown={onKeyDown}
              onContextMenu={(e) => {
                // Shift+F10 and the menu key ask the tree, which holds the focus.
                const row = rowAt(cursor)
                if (e.target !== e.currentTarget || !row) return
                e.preventDefault()
                const at = (document.getElementById(rowId(row.key)) ?? e.currentTarget).getBoundingClientRect()
                openMenu(row, at.left + 24, at.bottom)
              }}
            >
              <div ref={windowed.listRef} role="none">
                <div style={{ height: windowed.before }} />
                {windowed.indexes.map((i) => {
                  const row = rows[i]
                  return (
                    <div key={row.key} ref={windowed.rowRef(i)} style={ROW_BOX} role="none">
                      <Row
                        row={row}
                        colour={colours.get(row.type.guid)!}
                        selected={row.kind === 'record' && selected.has(row.key)}
                        cursor={cursor === row.key}
                        over={dragOver === row.key}
                        open={opened === row.key}
                        onToggle={() => fold(row.key)}
                        onClick={(e) => { pick(row, e); list.current?.focus({ preventScroll: true }) }}
                        onDoubleClick={() => (row.kind === 'type' ? fold(row.key) : openRecord(row.key))}
                        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu(row, e.clientX, e.clientY) }}
                        onDragStart={(e) => dragStart(row, e)}
                        onDragOver={(e) => {
                          if (readOnly || row.kind !== 'record' || !e.dataTransfer.types.includes(RECORDS_DRAG_TYPE)) return
                          e.preventDefault()
                          setDragOver(row.key)
                        }}
                        onDragLeave={() => setDragOver((was) => (was === row.key ? null : was))}
                        onDrop={(e) => drop(row, e)}
                      />
                    </div>
                  )
                })}
                <div style={{ height: windowed.after }} />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Below the list, so that selecting never moves the rows. */}
      {chosen.length > 0 && (
        <div className="labiia-records-bar">
          <button type="button" className="secondary" disabled={chosen.length !== 1} onClick={() => openRecord(chosenGuids[0])}>{t('common.open')}</button>
          <button type="button" className="secondary" disabled={!sameType || readOnly} title={chosen.length > 1 && !sameType ? t('labiia.records.panel.mergeSameType') : t('labiia.records.panel.mergeHint')} onClick={() => askMerge(chosenGuids, fullest(chosenGuids))}>{t('labiia.records.merge.apply')}</button>
          <button type="button" className="secondary" disabled={readOnly} onClick={() => askDelete(chosenGuids)}>{t('common.delete')}</button>
          <span className="labiia-records-note" role="status">{t('labiia.records.panel.selected', { count: chosen.length })}</span>
        </div>
      )}

      {menu && (
        <PanelMenu
          at={menu}
          row={rowAt(menu.key)}
          types={types}
          readOnly={readOnly}
          sameType={sameType}
          onClose={() => setMenu(null)}
          actions={{
            newRecord: (typeGuid) => openNewRecord({ typeGuid }),
            newType: () => openRecordTypes(),
            editType: (typeGuid) => openRecordTypes(typeGuid),
            deleteType: askDeleteType,
            table: openRecordsTable,
            copy: (typeGuid, recordGuid) => { if (!editRefused()) setDialog({ kind: 'copy', typeGuid, recordGuid }) },
            open: openRecord,
            merge: () => askMerge(menu.guids, fullest(menu.guids)),
            remove: () => askDelete(menu.guids)
          }}
        />
      )}

      {dialog?.kind === 'delete' && <DeleteRecordsDialog guids={dialog.guids} nameOf={nameOf} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete-type' && <DeleteTypeDialog typeGuid={dialog.typeGuid} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'merge' && (
        <MergeRecordsDialog
          guids={dialog.guids}
          into={dialog.into}
          nameOf={nameOf}
          onClose={(kept) => {
            setDialog(null)
            if (!kept) return
            anchor.current = kept
            select([kept])
            setCursor(kept)
          }}
        />
      )}
      {dialog?.kind === 'copy' && <ToCharacteristicDialog typeGuid={dialog.typeGuid} recordGuid={dialog.recordGuid} onClose={() => setDialog(null)} />}
    </div>
  )
}

function Row({ row, colour, selected, cursor, over, open, onToggle, ...handlers }: {
  row: PanelRow
  colour: string
  selected: boolean
  cursor: boolean
  over: boolean
  open: boolean
  onToggle: () => void
  onClick: (e: MouseEvent) => void
  onDoubleClick: () => void
  onContextMenu: (e: MouseEvent) => void
  onDragStart: (e: DragEvent) => void
  onDragOver: (e: DragEvent) => void
  onDragLeave: () => void
  onDrop: (e: DragEvent) => void
}) {
  const { t, i18n } = useTranslation()
  const classes = `labiia-record-row ${row.kind}${selected ? ' selected' : ''}${cursor ? ' cursor' : ''}${over ? ' over' : ''}${open ? ' open' : ''}`
  if (row.kind === 'type') {
    return (
      <div id={rowId(row.key)} role="treeitem" aria-level={1} aria-expanded={row.expanded} className={classes} draggable title={row.type.description || row.type.name} {...handlers}>
        <span className="labiia-record-toggle" aria-hidden="true" onClick={(e) => { e.stopPropagation(); onToggle() }} onDoubleClick={(e) => e.stopPropagation()}>
          <Icon icon={row.expanded ? faChevronDown : faChevronRight} />
        </span>
        <span className="color-pip" style={{ background: colour, ['--pip' as string]: colour }} />
        <span className="labiia-record-name">{row.type.name}</span>
        <span className="labiia-record-count">{row.count}</span>
      </div>
    )
  }
  const summary = summaryOf(row.record, row.type, i18n.language)
  const name = row.name || t('labiia.records.about.nobody')
  const passages = t('labiia.records.delete.passages', { count: row.record.evidence.length })
  return (
    <div
      id={rowId(row.key)}
      role="treeitem"
      aria-level={2}
      aria-selected={selected}
      className={classes}
      draggable
      title={[name, summary, passages].filter(Boolean).join('\n')}
      {...handlers}
    >
      <span className="labiia-record-text">
        <span className={`labiia-record-name${row.name ? '' : ' none'}`}>{name}</span>
        <span className="labiia-record-about">{summary || t('labiia.records.panel.unfilled')}</span>
      </span>
      <span className="labiia-record-count" aria-label={passages}>{row.record.evidence.length}</span>
    </div>
  )
}

interface MenuActions {
  newRecord: (typeGuid: string) => void
  newType: () => void
  editType: (typeGuid: string) => void
  deleteType: (typeGuid: string) => void
  table: (typeGuid: string) => void
  copy: (typeGuid: string, recordGuid?: string) => void
  open: (recordGuid: string) => void
  merge: () => void
  remove: () => void
}

/** The menu of the New button (no row), of a type, or of records. */
function PanelMenu({ at, row, types, readOnly, sameType, actions, onClose }: {
  at: { x: number; y: number; key: string | null; guids: string[] }
  row: PanelRow | undefined
  types: RecordType[]
  readOnly: boolean
  sameType: boolean
  actions: MenuActions
  onClose: () => void
}) {
  const { t } = useTranslation()
  const position = useClampedMenuPosition(at)
  const menu = position.ref
  // The keyboard goes into the menu and comes back to where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const box = menu.current
    box?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled])')?.focus()
    return () => { if (before?.isConnected && box?.contains(document.activeElement)) before.focus() }
  }, [menu])
  const onKeyDown = (e: KeyboardEvent): void => {
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') return onClose()
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const current = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      items[(current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      items[current]?.click()
    }
  }
  const item = (label: ReactNode, run: () => void, opts: { disabled?: boolean; danger?: boolean; key?: string } = {}) => (
    <div
      key={opts.key}
      className="context-menu-item"
      role="menuitem"
      tabIndex={-1}
      aria-disabled={opts.disabled || undefined}
      style={{ ...(opts.disabled ? { opacity: 0.5, cursor: 'default' } : {}), ...(opts.danger ? { color: 'var(--menu-fg-danger)' } : {}) }}
      onClick={() => {
        if (opts.disabled) return
        onClose()
        run()
      }}
    >
      {label}
    </div>
  )
  const separator = <div className="context-menu-separator" role="separator" />
  return createPortal(
    <div
      ref={position.ref}
      className="context-menu labiia-records-menu"
      role="menu"
      data-keeps-selection
      style={{ left: position.x, top: position.y }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
    >
      {!row && (
        <>
          {types.map((type) => item(t('labiia.records.panel.newOf', { name: type.name }), () => actions.newRecord(type.guid), { key: type.guid, disabled: readOnly }))}
          {types.length > 0 && separator}
          {item(t('labiia.records.type.new'), actions.newType, { disabled: readOnly })}
        </>
      )}
      {row?.kind === 'type' && (
        <>
          {item(t('labiia.records.panel.newOf', { name: row.type.name }), () => actions.newRecord(row.key), { disabled: readOnly })}
          {item(t('labiia.records.panel.table'), () => actions.table(row.key))}
          {item(t('labiia.records.copy.menu'), () => actions.copy(row.key), { disabled: readOnly || row.type.fields.length === 0 })}
          {separator}
          {item(t('labiia.records.type.editMenu'), () => actions.editType(row.key), { disabled: readOnly })}
          {item(t('labiia.records.type.new'), actions.newType, { disabled: readOnly })}
          {separator}
          {item(t('labiia.records.type.deleteMenu'), () => actions.deleteType(row.key), { disabled: readOnly, danger: true })}
        </>
      )}
      {row?.kind === 'record' && (
        <>
          {at.guids.length === 1 && item(t('common.open'), () => actions.open(row.key))}
          {item(t('labiia.records.panel.table'), () => actions.table(row.type.guid))}
          {at.guids.length === 1 && item(t('labiia.records.copy.menu'), () => actions.copy(row.type.guid, row.key), { disabled: readOnly || row.type.fields.length === 0 })}
          {at.guids.length > 1 && item(t('labiia.records.merge.apply'), actions.merge, { disabled: readOnly || !sameType })}
          {separator}
          {item(t('common.delete'), actions.remove, { disabled: readOnly, danger: true })}
        </>
      )}
    </div>,
    document.body
  )
}
