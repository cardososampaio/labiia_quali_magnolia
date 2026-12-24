/**
 * The Cases panel: who speaks in the material. It lists each case with its
 * role, its characteristics and where it is heard, and is where cases are
 * made, named, merged and told which speech and documents are theirs.
 */
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { Code } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { usePendingSelectionStore, type PendingSelection } from '../../stores/pending-selection-store'
import { useCheckoutLockedBy, useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import { useClampedMenuPosition } from '../../utils/use-clamped-menu-position'
import { Icon, faMagnifyingGlass, faPlus, faXmark } from '../../components/Icon'
import { openAttributeGridAtCase } from '../attributes/attribute-grid-store'
import { openCodeTool } from '../code-tools/store'
import { gridLabels } from '../attributes/attribute-grid-columns'
import type { CaseRole } from '../state/model'
import { editRefused } from '../state/edit'
import { useLabiiaState } from '../state/store'
import { systemCodes } from '../system-codes'
import { useWindowedRows, ROW_BOX } from '../windowed-rows'
import { CasesDialog, showPassages, type CasesDialogState } from './CasesPanelDialogs'
import {
  caseIndex, createTraits, homonyms, listedCases, speechTurns, wholeDocumentsOf,
  type CaseSort, type CaseTraits, type CaseUse
} from './cases-panel-model'
import { markSpeech, projectCases, renameCase, setCaseRole, type ProjectCase } from './edit'
import { recogniseSpeakers } from './speakers-actions'
import './cases-panel.css'

/** Cases being dragged: a JSON list of `{ guid, name }`. */
export const CASES_DRAG_TYPE = 'application/x-labiia-cases'

const ROW_HEIGHT = 40
const rowId = (guid: string): string => `labiia-case-${guid}`

function draggedCaseGuids(data: DataTransfer): string[] {
  try {
    const parsed: unknown = JSON.parse(data.getData(CASES_DRAG_TYPE))
    return Array.isArray(parsed) ? parsed.flatMap((c) => (typeof c?.guid === 'string' ? [c.guid] : [])) : []
  } catch {
    return []
  }
}

const NO_CODES: Code[] = []

/** The passage selected on screen, if it is still selected there. */
function currentSpeech(): PendingSelection | null {
  const { selection } = usePendingSelectionStore.getState()
  if (selection?.kind === 'text' && selection.isCurrent && !selection.isCurrent()) return null
  return speechTurns(selection).length > 0 ? selection : null
}

export function CasesPanel({ onClose }: { onClose?: () => void }) {
  const { t, i18n } = useTranslation()
  // The same empty list while there is none, so that nothing is redone.
  const caseCodes = useCodeStore((s) => {
    const found = systemCodes('cases', s.codes)
    return found.length > 0 ? found : NO_CODES
  })
  const sources = useDocumentStore((s) => s.sources)
  const viewed = useDocumentStore((s) => s.viewedDocumentGuid)
  const tags = useTagStore((s) => s.tags)
  const categories = useTagStore((s) => s.categories)
  const data = useLabiiaState((s) => s.data)
  const lockedBy = useCheckoutLockedBy()
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const readOnly = !!lockedBy || newerFormat
  const pending = usePendingSelectionStore((s) => s.selection)
  const canMark = !readOnly && speechTurns(pending).length > 0

  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<CaseRole | 'all'>('all')
  const [sort, setSort] = useState<CaseSort>('name')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [cursorGuid, setCursor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; guids: string[] } | null>(null)
  const [dialog, setDialog] = useState<CasesDialogState | null>(null)
  const [message, setMessage] = useState('')
  const [dragOver, setDragOver] = useState<string | null>(null)
  const [reveal, setReveal] = useState(0)
  const anchor = useRef<string | null>(null)
  const list = useRef<HTMLDivElement>(null)

  // eslint-disable-next-line react-hooks/exhaustive-deps -- read from the stores, which these two say have changed
  const cases = useMemo(() => projectCases(), [caseCodes, data.cases])
  const index = useMemo(() => caseIndex(sources, cases), [sources, cases])
  const [traitsOf] = useState(createTraits)
  const labels = useMemo(gridLabels, [t, i18n.language])
  const traits = useMemo(
    () => traitsOf(cases.map((c) => c.codeGuid), tags, categories, data.attributeMeta, labels),
    [traitsOf, cases, tags, categories, data.attributeMeta, labels]
  )
  const sameName = useMemo(() => homonyms(cases), [cases])
  const visible = useMemo(
    () => listedCases(cases, index, { search, role, sort, locale: i18n.language }),
    [cases, index, search, role, sort, i18n.language]
  )
  const positions = useMemo(() => new Map(visible.map((c, i) => [c.codeGuid, i])), [visible])
  const rows = useWindowedRows(visible.length, ROW_HEIGHT)

  // Actions never reach cases the search or the filter keeps out of sight.
  const chosen = useMemo(() => visible.filter((c) => selected.has(c.codeGuid)).map((c) => c.codeGuid), [visible, selected])
  const cursor = cursorGuid && positions.has(cursorGuid) ? cursorGuid : chosen[0] ?? visible[0]?.codeGuid ?? null

  const nameOf = (guid: string): string => cases.find((c) => c.codeGuid === guid)?.name ?? ''

  const select = (guids: Iterable<string>): void => setSelected(new Set(guids))
  const range = (from: string, to: string): string[] => {
    const a = positions.get(from) ?? positions.get(to)!
    const b = positions.get(to)!
    return visible.slice(Math.min(a, b), Math.max(a, b) + 1).map((c) => c.codeGuid)
  }

  /** What a click on a row, or Space on it, selects; as in the Codes panel,
   *  Shift adds the range to what is selected. */
  const pick = (guid: string, keys: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): void => {
    setCursor(guid)
    setMessage('')
    if (keys.shiftKey && anchor.current) return select([...selected, ...range(anchor.current, guid)])
    anchor.current = guid
    if (!keys.ctrlKey && !keys.metaKey) return select([guid])
    const next = new Set(selected)
    if (!next.delete(guid)) next.add(guid)
    setSelected(next)
  }

  useEffect(() => {
    if (!reveal || !cursor) return
    const row = document.getElementById(rowId(cursor))
    if (row) row.scrollIntoView?.({ block: 'nearest' })
    else rows.scrollTo(positions.get(cursor) ?? -1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [reveal])

  const viewSpeech = (guids: string[]): void => {
    if (guids.length === 0) return
    const marked = guids.some((g) => (index.get(g)?.passages ?? 0) > 0)
    // Whole documents have no passage to list, so they are shown apart.
    if (marked && wholeDocumentsOf(guids, cases, sources).length === 0) showPassages(guids)
    else setDialog({ kind: 'speech', guids })
  }

  const mark = (guid: string): void => {
    const speech = currentSpeech()
    if (!speech) return setMessage(t('labiia.cases.panel.markSpeechHint'))
    const marked = markSpeech(guid, speech.sourceGuid, speechTurns(speech))
    if (marked) setMessage(t('labiia.cases.panel.marked', { count: marked, name: nameOf(guid) }))
    else if (!readOnly) setMessage(t('labiia.cases.panel.alreadyMarked', { name: nameOf(guid) }))
  }

  const askMerge = (guids: string[], into?: string): void => {
    if (guids.length < 2 || editRefused()) return
    const passages = (g: string): number => index.get(g)?.passages ?? 0
    setDialog({ kind: 'merge', guids, into: into ?? guids.reduce((best, g) => (passages(g) > passages(best) ? g : best)) })
  }

  const rename = (guid: string): void => {
    if (!editRefused()) setRenaming(guid)
  }

  const stopRenaming = (name: string | null): void => {
    if (renaming && name !== null) renameCase(renaming, name)
    setRenaming(null)
    list.current?.focus()
  }

  // ── Keyboard: as in the Codes panel ─────────────────────────────────

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.target !== e.currentTarget || !cursor) return
    const at = positions.get(cursor)!
    const targets = selected.has(cursor) ? chosen : [cursor]
    const act = (fn: () => void): void => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    const go = (to: number): void => act(() => {
      const guid = visible[Math.min(Math.max(to, 0), visible.length - 1)].codeGuid
      setCursor(guid)
      setReveal((n) => n + 1)
      if (e.shiftKey) {
        anchor.current ??= cursor
        select([...selected, ...range(anchor.current, guid)])
      }
    })
    const mod = e.ctrlKey || e.metaKey
    switch (e.key) {
      case 'ArrowDown': return go(at + 1)
      case 'ArrowUp': return go(at - 1)
      case 'PageDown': return go(at + 10)
      case 'PageUp': return go(at - 10)
      case 'Home': return go(0)
      case 'End': return go(visible.length - 1)
      case ' ': return act(() => pick(cursor, e))
      case 'Enter': return act(() => viewSpeech(targets))
      case 'F2': return act(() => rename(cursor))
      case 'Delete':
      case 'Backspace': return act(() => { if (!editRefused()) setDialog({ kind: 'delete', guids: targets }) })
      case 'Escape': return act(() => select([]))
      default:
        if (mod && !e.altKey && e.key.toLowerCase() === 'a') act(() => select(visible.map((c) => c.codeGuid)))
    }
  }

  // ── Menu ─────────────────────────────────────────────────────────────

  /** The menu of a row acts on the whole selection when the row is in it. */
  const openMenu = (guid: string, x: number, y: number): void => {
    const inSelection = selected.has(guid)
    if (!inSelection) {
      anchor.current = guid
      select([guid])
    }
    setCursor(guid)
    setMenu({ x, y, guids: inSelection ? chosen : [guid] })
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

  const dragStart = (guid: string, e: DragEvent): void => {
    const guids = selected.has(guid) ? chosen : [guid]
    if (!selected.has(guid)) {
      anchor.current = guid
      select([guid])
      setCursor(guid)
    }
    e.dataTransfer.setData(CASES_DRAG_TYPE, JSON.stringify(guids.map((g) => ({ guid: g, name: nameOf(g) }))))
    e.dataTransfer.effectAllowed = 'copyMove'
  }

  const drop = (target: string, e: DragEvent): void => {
    setDragOver(null)
    if (!e.dataTransfer.types.includes(CASES_DRAG_TYPE)) return
    e.preventDefault()
    const others = draggedCaseGuids(e.dataTransfer).filter((g) => g !== target)
    if (others.length) askMerge([target, ...others], target)
  }

  // A case dropped on the selected text of a document says who spoke it. The
  // document's own drop only knows codes, so this is heard before it.
  const markRef = useRef(mark)
  markRef.current = mark
  useEffect(() => {
    const onText = (e: globalThis.DragEvent): boolean =>
      !!e.dataTransfer?.types.includes(CASES_DRAG_TYPE) && !!(e.target as Element | null)?.closest?.('.text-document, .textLayer')
    const over = (e: globalThis.DragEvent) => {
      if (!onText(e) || !currentSpeech()) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
    }
    const dropped = (e: globalThis.DragEvent) => {
      if (!onText(e)) return
      e.preventDefault()
      e.stopPropagation()
      // One passage is one person's speech.
      const guids = draggedCaseGuids(e.dataTransfer!)
      if (guids.length === 1) markRef.current(guids[0])
    }
    document.addEventListener('dragover', over, true)
    document.addEventListener('drop', dropped, true)
    return () => {
      document.removeEventListener('dragover', over, true)
      document.removeEventListener('drop', dropped, true)
    }
  }, [])

  // ── Drawing ──────────────────────────────────────────────────────────

  const viewedSource = sources.find((s) => s.guid === viewed)
  const canRecognise = !!viewedSource && viewedSource.sourceType !== 'survey' && viewedSource.sourceType !== 'image' && !readOnly
  const single = chosen.length === 1 ? chosen[0] : null

  return (
    <div className="panel labiia-cases" data-keeps-selection>
      <div className="panel-header">
        {searchOpen ? (
          <input
            type="text"
            className="labiia-cases-search"
            value={search}
            autoFocus
            aria-label={t('labiia.cases.panel.search')}
            placeholder={t('labiia.cases.panel.search')}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setSearchOpen(false); setSearch('') } }}
          />
        ) : (
          <span style={{ flex: 1 }}>{t('labiia.cases.title')}</span>
        )}
        {cases.length > 0 && (
          <button
            className="panel-header-search"
            onClick={() => { setSearchOpen(!searchOpen); setSearch('') }}
            title={searchOpen ? t('common.closeSearch') : t('labiia.cases.panel.search')}
            aria-label={searchOpen ? t('common.closeSearch') : t('labiia.cases.panel.search')}
          >
            <Icon icon={searchOpen ? faXmark : faMagnifyingGlass} />
          </button>
        )}
        <button
          className="panel-header-add"
          disabled={readOnly}
          onClick={() => { if (!editRefused()) setDialog({ kind: 'new' }) }}
          title={t('labiia.cases.panel.new')}
          aria-label={t('labiia.cases.panel.new')}
        >
          <Icon icon={faPlus} />
        </button>
        {onClose && <button className="panel-header-close" onClick={onClose} title={t('panel.close')} aria-label={t('panel.close')}><Icon icon={faXmark} /></button>}
      </div>

      {cases.length > 0 && (
        <>
          <div className="labiia-cases-bar">
            <select aria-label={t('labiia.cases.panel.roleFilter')} value={role} onChange={(e) => setRole(e.target.value as CaseRole | 'all')}>
              <option value="all">{t('labiia.cases.panel.allRoles')}</option>
              <option value="participant">{t('labiia.cases.panel.participants')}</option>
              <option value="moderator">{t('labiia.cases.panel.moderators')}</option>
            </select>
            <select aria-label={t('labiia.cases.panel.sort')} value={sort} onChange={(e) => setSort(e.target.value as CaseSort)}>
              <option value="name">{t('labiia.cases.panel.sortName')}</option>
              <option value="passages">{t('labiia.cases.panel.sortPassages')}</option>
              <option value="documents">{t('labiia.cases.panel.sortDocuments')}</option>
            </select>
          </div>
          <div className="labiia-cases-bar">
            <button type="button" className="secondary" disabled={chosen.length === 0} onClick={() => viewSpeech(chosen)}>
              {t('labiia.cases.panel.viewSpeech')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!single || !canMark}
              title={t(single && canMark ? 'labiia.cases.panel.markSpeechFor' : 'labiia.cases.panel.markSpeechHint')}
              onMouseDown={(e) => e.preventDefault()} // keeps the passage selected
              onClick={() => single && mark(single)}
            >
              {t('labiia.cases.panel.markSpeech')}
            </button>
            <button type="button" className="secondary" disabled={chosen.length < 2 || readOnly} onClick={() => askMerge(chosen)}>
              {t('labiia.cases.panel.merge')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={chosen.length === 0}
              aria-haspopup="menu"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                const at = e.currentTarget.getBoundingClientRect()
                setMenu({ x: at.left, y: at.bottom, guids: chosen })
              }}
            >
              {t('labiia.cases.panel.more')}
            </button>
          </div>
        </>
      )}
      {message && <p role="status" className="labiia-cases-message">{message}</p>}
      {readOnly && <p className="labiia-cases-message">{t('labiia.cases.panel.readOnly')}</p>}

      <div className="panel-content">
        {cases.length === 0 ? (
          <div className="empty-state labiia-cases-empty">
            <p>{t('labiia.cases.panel.emptyText')}</p>
            <button type="button" disabled={readOnly} onClick={() => { if (!editRefused()) setDialog({ kind: 'new' }) }}>
              {t('labiia.cases.panel.new')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!canRecognise}
              title={canRecognise || readOnly ? undefined : t('labiia.cases.panel.recogniseHint')}
              onClick={() => viewedSource && recogniseSpeakers([viewedSource.guid])}
            >
              {t('labiia.cases.panel.recognise')}
            </button>
          </div>
        ) : (
          <>
            <div className="labiia-cases-columns" aria-hidden="true">
              <span title={t('labiia.cases.panel.passagesHint')}>{t('labiia.cases.panel.passagesColumn')}</span>
              <span title={t('labiia.cases.panel.documentsHint')}>{t('labiia.cases.panel.documentsColumn')}</span>
            </div>
            {visible.length === 0 && <p className="labiia-cases-message">{t('labiia.cases.panel.noMatch')}</p>}
            <div
              ref={list}
              role="listbox"
              aria-multiselectable="true"
              aria-label={t('labiia.cases.title')}
              aria-activedescendant={cursor ? rowId(cursor) : undefined}
              tabIndex={0}
              className="labiia-cases-list"
              onKeyDown={onKeyDown}
              onContextMenu={(e) => {
                // Shift+F10 and the menu key ask the list, which holds the focus.
                if (e.target !== e.currentTarget || !cursor) return
                e.preventDefault()
                const at = (document.getElementById(rowId(cursor)) ?? e.currentTarget).getBoundingClientRect()
                openMenu(cursor, at.left + 24, at.bottom)
              }}
            >
              <div ref={rows.listRef}>
                <div style={{ height: rows.before }} />
                {rows.indexes.map((i) => {
                  const c = visible[i]
                  const g = c.codeGuid
                  return (
                    <div key={g} ref={rows.rowRef(i)} style={ROW_BOX} role="presentation">
                      <CaseRow
                        item={c}
                        use={index.get(g)}
                        traits={traits(g)}
                        selected={selected.has(g)}
                        cursor={cursor === g}
                        over={dragOver === g}
                        homonym={sameName.has(g)}
                        renaming={renaming === g}
                        handlers={{
                          onClick: (e) => { pick(g, e); list.current?.focus({ preventScroll: true }) },
                          onDoubleClick: () => viewSpeech([g]),
                          onContextMenu: (e) => { e.preventDefault(); e.stopPropagation(); openMenu(g, e.clientX, e.clientY) },
                          onDragStart: (e) => dragStart(g, e),
                          onDragOver: (e) => {
                            if (readOnly || !e.dataTransfer.types.includes(CASES_DRAG_TYPE)) return
                            e.preventDefault()
                            setDragOver(g)
                          },
                          onDragLeave: () => setDragOver((was) => (was === g ? null : was)),
                          onDrop: (e) => drop(g, e),
                          onRenamed: stopRenaming,
                          onMergeSame: () => askMerge(sameName.get(g) ?? [], g)
                        }}
                      />
                    </div>
                  )
                })}
                <div style={{ height: rows.after }} />
              </div>
            </div>
          </>
        )}
      </div>

      {menu && menu.guids.length > 0 && (
        <CaseMenu
          at={menu}
          readOnly={readOnly}
          canMark={canMark}
          homonym={menu.guids.length === 1 && sameName.has(menu.guids[0])}
          onClose={() => setMenu(null)}
          actions={{
            speech: () => viewSpeech(menu.guids),
            mark: () => mark(menu.guids[0]),
            rename: () => rename(menu.guids[0]),
            colour: () => setDialog({ kind: 'color', guids: menu.guids }),
            role: (r) => setCaseRole(menu.guids, r),
            whole: () => setDialog({ kind: 'whole', guid: menu.guids[0] }),
            aliases: () => setDialog({ kind: 'aliases', guid: menu.guids[0] }),
            characteristics: () => openAttributeGridAtCase(menu.guids[0]),
            relations: () => openCodeTool('relations', menu.guids[0]),
            merge: () => askMerge(menu.guids.length > 1 ? menu.guids : sameName.get(menu.guids[0]) ?? [], menu.guids.length > 1 ? undefined : menu.guids[0]),
            remove: () => setDialog({ kind: 'delete', guids: menu.guids })
          }}
        />
      )}

      {dialog && (
        <CasesDialog
          state={dialog}
          cases={cases}
          index={index}
          onClose={(kept) => {
            setDialog(null)
            if (!kept) return
            anchor.current = kept
            select([kept])
            setCursor(kept)
            setReveal((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}

interface RowHandlers {
  onClick: (e: MouseEvent) => void
  onDoubleClick: () => void
  onContextMenu: (e: MouseEvent) => void
  onDragStart: (e: DragEvent) => void
  onDragOver: (e: DragEvent) => void
  onDragLeave: () => void
  onDrop: (e: DragEvent) => void
  /** The new name, or null to keep the old one. */
  onRenamed: (name: string | null) => void
  onMergeSame: () => void
}

interface RowProps {
  item: ProjectCase
  use: CaseUse | undefined
  traits: CaseTraits
  selected: boolean
  cursor: boolean
  over: boolean
  homonym: boolean
  renaming: boolean
  handlers: RowHandlers
}

function CaseRow({ item, use, traits, selected, cursor, over, homonym, renaming, handlers }: RowProps) {
  const { t } = useTranslation()
  const role = t(`labiia.cases.panel.${item.role}`)
  const passages = use?.passages ?? 0
  const documents = use?.documents.size ?? 0
  const about = [
    item.name,
    role,
    traits.detail,
    item.aliases.length ? t('labiia.cases.panel.aliasesLine', { names: item.aliases.join(', ') }) : '',
    t('labiia.cases.panel.rowPassages', { count: passages }),
    t('labiia.cases.panel.rowDocuments', { count: documents })
  ].filter(Boolean).join('\n')
  return (
    <div
      id={rowId(item.codeGuid)}
      role="option"
      aria-selected={selected}
      className={`labiia-case-row${selected ? ' selected' : ''}${cursor ? ' cursor' : ''}${over ? ' over' : ''}`}
      title={about}
      draggable={!renaming}
      onClick={handlers.onClick}
      onDoubleClick={handlers.onDoubleClick}
      onContextMenu={handlers.onContextMenu}
      onDragStart={handlers.onDragStart}
      onDragOver={handlers.onDragOver}
      onDragLeave={handlers.onDragLeave}
      onDrop={handlers.onDrop}
    >
      <span className="color-pip" style={{ background: item.color || '#888', ['--pip' as string]: item.color || '#888' }} />
      <span className="labiia-case-text">
        {renaming ? (
          <RenameField name={item.name} onDone={handlers.onRenamed} />
        ) : (
          <span className="labiia-case-name">
            <span>{item.name}</span>
            {homonym && (
              <button
                type="button"
                tabIndex={-1}
                className="labiia-case-same"
                title={t('labiia.cases.panel.sameNameHint')}
                onClick={(e) => { e.stopPropagation(); handlers.onMergeSame() }}
              >
                {t('labiia.cases.panel.sameName')}
              </button>
            )}
          </span>
        )}
        <span className="labiia-case-about">{[role, traits.summary].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="labiia-case-count">{passages}</span>
      <span className="labiia-case-count">{documents}</span>
    </div>
  )
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(name)
  const done = useRef(false)
  const finish = (next: string | null): void => {
    if (done.current) return
    done.current = true
    onDone(next)
  }
  return (
    <input
      type="text"
      className="labiia-case-rename"
      aria-label={t('labiia.cases.panel.name')}
      value={value}
      autoFocus
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(value)
        else if (e.key === 'Escape') finish(null)
      }}
    />
  )
}

interface MenuActions {
  speech: () => void
  mark: () => void
  rename: () => void
  colour: () => void
  role: (role: CaseRole) => void
  whole: () => void
  aliases: () => void
  characteristics: () => void
  relations: () => void
  merge: () => void
  remove: () => void
}

function CaseMenu({ at, readOnly, canMark, homonym, actions, onClose }: {
  at: { x: number; y: number; guids: string[] }
  readOnly: boolean
  canMark: boolean
  homonym: boolean
  actions: MenuActions
  onClose: () => void
}) {
  const { t } = useTranslation()
  const position = useClampedMenuPosition(at)
  const one = at.guids.length === 1
  const item = (label: ReactNode, run: () => void, opts: { disabled?: boolean; title?: string; danger?: boolean } = {}) => (
    <div
      className="context-menu-item"
      aria-disabled={opts.disabled || undefined}
      title={opts.title}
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
  return createPortal(
    <div
      ref={position.ref}
      className="context-menu"
      style={{ left: position.x, top: position.y }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {item(t('labiia.cases.panel.viewSpeech'), actions.speech)}
      {one && item(t('labiia.cases.panel.markSpeechFor'), actions.mark, {
        disabled: !canMark,
        title: canMark ? undefined : t('labiia.cases.panel.markSpeechHint')
      })}
      <div className="context-menu-separator" />
      {one && item(t('common.rename'), actions.rename, { disabled: readOnly })}
      {item(t('labiia.cases.panel.colour'), actions.colour, { disabled: readOnly })}
      {item(t('labiia.cases.panel.asParticipant'), () => actions.role('participant'), { disabled: readOnly })}
      {item(t('labiia.cases.panel.asModerator'), () => actions.role('moderator'), { disabled: readOnly })}
      {one && (
        <>
          <div className="context-menu-separator" />
          {item(t('labiia.cases.panel.wholeDocuments'), actions.whole, { disabled: readOnly })}
          {item(t('labiia.cases.panel.aliases'), actions.aliases, { disabled: readOnly })}
          {item(t('labiia.cases.panel.characteristics'), actions.characteristics)}
          {item(t('labiia.codeTools.relations'), actions.relations)}
        </>
      )}
      <div className="context-menu-separator" />
      {!one && item(t('labiia.cases.panel.mergeCases'), actions.merge, { disabled: readOnly })}
      {homonym && item(t('labiia.cases.panel.mergeSameName'), actions.merge, { disabled: readOnly })}
      {item(t('common.delete'), actions.remove, { disabled: readOnly, danger: true })}
    </div>,
    document.body
  )
}
