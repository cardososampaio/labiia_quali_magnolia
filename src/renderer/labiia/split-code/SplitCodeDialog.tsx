/**
 * "Dividir em subcódigos": the passages of a code on one side, the subcodes
 * as columns of boxes, and the current passage in its context. Worked from
 * the keyboard: arrows move, 1 to 9 tick, Space ticks the box in focus, 0
 * clears the passage. Nothing changes in the project until "Dividir".
 */
import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { codeColourPresetsFor, nextCodeColour } from '../../utils/code-colours'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useModal } from '../cases/speakers-modal'
import type { CodeToolProps } from '../code-tools/CodeToolDialogs'
import { codePoints } from '../text-match/positions'
import { useFixedRows } from './fixed-rows'
import { cellLabel, childrenOf, passagesOf, readable, textAround, whereIs, type CodePassage } from './passages'
import { beforeBulkChange } from '../snapshots/auto'
import { applySplit, columnsOf, nameProblem, type SplitColumn } from './split'
import './tool-list.css'

export const ROW_HEIGHT = 44
const HEAD_HEIGHT = 36
const CONTEXT_CHARS = 600

let columnCounter = 0
const newColumn = (color: string): SplitColumn => ({ id: `new-${++columnCounter}`, name: '', color })

/** A click on a box leaves the keyboard with the list. */
const keepFocus = (e: MouseEvent<HTMLElement>): void => {
  e.preventDefault()
  e.currentTarget.closest<HTMLElement>('[role="grid"]')?.focus({ preventScroll: true })
}

export function SplitCodeDialog({ codeGuid, onClose }: CodeToolProps) {
  const { t } = useTranslation()
  const code = useCodeStore((s) => s.findCode(codeGuid))
  const sources = useDocumentStore((s) => s.sources)
  const contents = useDocumentStore((s) => s.sourceContents)
  const presets = usePreferencesStore(codeColourPresetsFor)
  const colourAfter = (color: string | undefined): string => nextCodeColour(presets, color)

  const [columns, setColumns] = useState<SplitColumn[]>(() => {
    const first = colourAfter(code?.color)
    return [newColumn(first), newColumn(colourAfter(first))]
  })
  const [marks, setMarks] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map())
  const [single, setSingle] = useState(true)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [stays, setStays] = useState(false)
  const [restName, setRestName] = useState(() => t('labiia.splitCode.generalName'))
  const [justification, setJustification] = useState('')
  const [current, setCurrent] = useState<string | null>(null)
  const [column, setColumn] = useState(0)

  const passages = useMemo(() => passagesOf(codeGuid, sources, contents), [codeGuid, sources, contents])
  const children = useMemo(() => (code ? childrenOf(code) : new Map()), [code])
  const done = useMemo(() => {
    const out = new Set<string>()
    for (const p of passages) if (columnsOf(p.selection, columns, marks).size) out.add(p.selection.guid)
    return out
  }, [passages, columns, marks])
  // The current row stays while it is the current one, so it can still be changed.
  const visible = useMemo(
    () => (onlyMissing ? passages.filter((p) => !done.has(p.selection.guid) || p.selection.guid === current) : passages),
    [passages, done, onlyMissing, current]
  )
  const found = visible.findIndex((p) => p.selection.guid === current)
  const at = found < 0 ? 0 : found
  const row: CodePassage | undefined = visible[at]
  const rows = useFixedRows(visible.length, ROW_HEIGHT, HEAD_HEIGHT)
  const { reveal } = rows
  useEffect(() => reveal(found), [current, found, reveal])

  const several = useMemo(() => [...marks.values()].some((ids) => ids.size > 1), [marks])
  const rest = stays ? null : { name: restName, color: colourAfter(columns[columns.length - 1]?.color ?? code?.color) }
  const problem = code ? nameProblem(code, { columns, marks, rest }) : null
  const moving = stays ? done.size : passages.length
  const hasWork = marks.size > 0 || justification.trim() !== '' || columns.some((c) => !c.existing && c.name.trim())

  const close = async (): Promise<void> => {
    if (hasWork && !(await window.api.askConfirm(t('labiia.splitCode.discard'), t('labiia.splitCode.discardButton')))) return
    onClose()
  }
  const modal = useModal(() => void close())
  const [applying, setApplying] = useState(false)
  if (!code) return null

  const guidAt = (i: number): string | null => visible[Math.max(0, Math.min(visible.length - 1, i))]?.selection.guid ?? null

  const tick = (passage: CodePassage, col: SplitColumn, on: boolean): void => {
    if (col.existing && passage.selection.codings.some((c) => c.codeGuid === col.id)) return
    setMarks((before) => {
      const next = new Map(before)
      const ids = new Set(single && on ? [] : before.get(passage.selection.guid))
      if (on) ids.add(col.id)
      else ids.delete(col.id)
      if (ids.size) next.set(passage.selection.guid, ids)
      else next.delete(passage.selection.guid)
      return next
    })
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || !row) return
    const move = (i: number): void => setCurrent(guidAt(i))
    const ticked = marks.get(row.selection.guid)
    const digit = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1
    if (e.key === 'ArrowDown') move(at + 1)
    else if (e.key === 'ArrowUp') move(at - 1)
    else if (e.key === 'PageDown') move(at + rows.pageSize)
    else if (e.key === 'PageUp') move(at - rows.pageSize)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(visible.length - 1)
    else if (e.key === 'ArrowRight') setColumn(Math.min(columns.length - 1, column + 1))
    else if (e.key === 'ArrowLeft') setColumn(Math.max(0, column - 1))
    else if (e.key === ' ') {
      const col = columns[column]
      if (col) { setCurrent(row.selection.guid); tick(row, col, !ticked?.has(col.id)) }
    } else if (digit >= 0 && columns[digit]) {
      setColumn(digit)
      if (single) {
        tick(row, columns[digit], true)
        // On to the next passage.
        setCurrent(guidAt(at + 1))
      } else {
        setCurrent(row.selection.guid)
        tick(row, columns[digit], !ticked?.has(columns[digit].id))
      }
    } else if (e.key === '0' || e.key === 'Delete' || e.key === 'Backspace') {
      setMarks((before) => { const next = new Map(before); next.delete(row.selection.guid); return next })
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  const rename = (id: string, patch: Partial<SplitColumn>): void => setColumns((all) => all.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  const remove = (id: string): void => {
    setColumns((all) => all.filter((c) => c.id !== id))
    setColumn(0)
    setMarks((before) => {
      const next = new Map<string, ReadonlySet<string>>()
      for (const [guid, ids] of before) {
        const kept = new Set([...ids].filter((x) => x !== id))
        if (kept.size) next.set(guid, kept)
      }
      return next
    })
  }
  const unused = code.children.filter((c) => !columns.some((x) => x.id === c.guid))
  const columnName = (c: SplitColumn, i: number): string => c.name.trim() || t('labiia.splitCode.placeholder', { n: i + 1 })

  const apply = async (): Promise<void> => {
    setApplying(true)
    await beforeBulkChange(t('labiia.snapshots.reason.split'))
    if (applySplit({ codeGuid, columns, marks, rest, justification })) onClose()
    else setApplying(false)
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 950 }}>
      <div className="modal labiia-tool" role="dialog" aria-modal="true" aria-labelledby="labiia-split-title" {...modal}>
        <h2 id="labiia-split-title">{t('labiia.splitCode.title', { name: code.name })}</h2>
        <p className="labiia-tool-note">{t('labiia.splitCode.intro')}</p>

        <div className="labiia-split-columns" role="group" aria-label={t('labiia.splitCode.subcodes')}>
          {columns.map((c, i) => (
            <span key={c.id} className="labiia-split-column">
              <b aria-hidden="true">{i + 1}</b>
              {c.existing ? (
                <>
                  <span className="color-pip" style={{ background: c.color }} />
                  <span>{c.name}</span>
                </>
              ) : (
                <>
                  <input type="color" value={c.color} aria-label={t('labiia.splitCode.columnColor', { n: i + 1 })} onChange={(e) => rename(c.id, { color: e.target.value })} />
                  <input
                    type="text"
                    value={c.name}
                    placeholder={t('labiia.splitCode.placeholder', { n: i + 1 })}
                    aria-label={t('labiia.splitCode.columnName', { n: i + 1 })}
                    onChange={(e) => rename(c.id, { name: e.target.value })}
                    {...(i === 0 ? { 'data-first': true } : {})}
                  />
                </>
              )}
              <button
                type="button"
                className="secondary labiia-tool-small"
                aria-label={t('labiia.splitCode.remove', { n: i + 1 })}
                title={t('labiia.splitCode.remove', { n: i + 1 })}
                onClick={() => remove(c.id)}
              >×</button>
            </span>
          ))}
          <button type="button" className="secondary labiia-tool-small" onClick={() => setColumns([...columns, newColumn(colourAfter(columns[columns.length - 1]?.color ?? code.color))])}>
            {t('labiia.splitCode.add')}
          </button>
          {unused.length > 0 && (
            <select
              value=""
              aria-label={t('labiia.splitCode.useExisting')}
              onChange={(e) => {
                const child = children.get(e.target.value)
                if (child) setColumns([...columns, { id: child.guid, name: child.name, color: child.color ?? '#888888', existing: true }])
              }}
            >
              <option value="">{t('labiia.splitCode.useExisting')}</option>
              {unused.map((c) => <option key={c.guid} value={c.guid}>{c.name}</option>)}
            </select>
          )}
        </div>

        <div className="labiia-tool-options">
          <label title={several ? t('labiia.splitCode.singleBlocked') : undefined}>
            <input type="checkbox" checked={single} disabled={several} onChange={(e) => setSingle(e.target.checked)} />
            {t('labiia.splitCode.single')}
          </label>
          <label>
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
            {t('labiia.splitCode.onlyMissing')}
          </label>
          <span className="labiia-tool-status" role="status">{t('labiia.splitCode.progress', { done: done.size, count: passages.length })}</span>
        </div>

        <div className="labiia-tool-body">
          <div
            ref={rows.ref}
            className="labiia-tool-list"
            role="grid"
            tabIndex={0}
            // Many subcodes get narrower boxes, so the passage stays readable.
            style={columns.length > 6 ? ({ '--labiia-box': '64px' } as CSSProperties) : undefined}
            aria-label={t('labiia.splitCode.list', { name: code.name })}
            aria-rowcount={visible.length + 1}
            aria-activedescendant={row ? `labiia-split-${row.selection.guid}` : undefined}
            onKeyDown={onKeyDown}
          >
            <div className="labiia-tool-head" role="row" style={{ height: HEAD_HEIGHT }}>
              {columns.map((c, i) => (
                <div key={c.id} role="columnheader" className="labiia-tool-box" title={columnName(c, i)}>
                  <span>{i + 1}</span>
                  <span className="labiia-tool-cut">{columnName(c, i)}</span>
                </div>
              ))}
              <div role="columnheader" className="labiia-tool-passage">{t('labiia.splitCode.passage')}</div>
            </div>
            <div className="labiia-tool-rows" role="rowgroup" style={{ height: rows.height }}>
              {rows.indexes.map((i) => {
                const passage = visible[i]
                if (!passage) return null
                const { selection, source } = passage
                const ids = columnsOf(selection, columns, marks)
                const where = whereIs(passage)
                const has = selection.codings.flatMap((c) => (columns.some((x) => x.id === c.codeGuid) ? [] : children.get(c.codeGuid)?.name ?? []))
                const text = readable(source, passage.text) || t('labiia.splitCode.noText')
                return (
                  <div
                    key={selection.guid}
                    id={`labiia-split-${selection.guid}`}
                    role="row"
                    aria-rowindex={i + 2}
                    aria-selected={i === at}
                    className={`labiia-tool-row${i === at ? ' current' : ''}`}
                    style={{ top: i * ROW_HEIGHT, height: ROW_HEIGHT }}
                    onClick={() => setCurrent(selection.guid)}
                  >
                    {columns.map((c, k) => {
                      const own = !!c.existing && selection.codings.some((x) => x.codeGuid === c.id)
                      return (
                        <label
                          key={c.id}
                          role="gridcell"
                          className={`labiia-tool-box${k === column ? ' focus' : ''}`}
                          title={own ? t('labiia.splitCode.alreadyHere') : columnName(c, k)}
                          onMouseDown={keepFocus}
                        >
                          <input
                            type="checkbox"
                            tabIndex={-1}
                            checked={ids.has(c.id)}
                            disabled={own}
                            aria-label={t('labiia.splitCode.mark', { name: columnName(c, k) })}
                            onChange={(e) => { setColumn(k); setCurrent(selection.guid); tick(passage, c, e.target.checked) }}
                          />
                        </label>
                      )
                    })}
                    <div role="gridcell" className="labiia-tool-passage">
                      <span dir="auto">{text.replace(/\s+/g, ' ')}</span>
                      <span className="labiia-tool-meta">
                        {[source.name, where, has.length ? t('labiia.splitCode.already', { name: has.join(', ') }) : ''].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
            {visible.length === 0 && <div className="labiia-tool-empty">{t(passages.length ? 'labiia.splitCode.allDone' : 'labiia.splitCode.empty')}</div>}
          </div>
          <aside className="labiia-tool-context" aria-label={t('labiia.splitCode.context')}>
            {row && <PassageContext passage={row} contents={contents} />}
          </aside>
        </div>

        <fieldset className="labiia-split-rest">
          <legend>{t('labiia.splitCode.restLabel')}</legend>
          <label>
            <input type="radio" name="labiia-split-rest" checked={!stays} onChange={() => setStays(false)} />
            {t('labiia.splitCode.restSubcode')}
          </label>
          <input type="text" value={restName} disabled={stays} aria-label={t('labiia.splitCode.restName')} onChange={(e) => setRestName(e.target.value)} />
          <label>
            <input type="radio" name="labiia-split-rest" checked={stays} onChange={() => setStays(true)} />
            {t('labiia.splitCode.restStay', { name: code.name })}
          </label>
        </fieldset>

        <input
          type="text"
          className="labiia-split-why"
          value={justification}
          placeholder={t('labiia.splitCode.justification')}
          aria-label={t('labiia.splitCode.justification')}
          onChange={(e) => setJustification(e.target.value)}
        />

        <div className="modal-actions">
          {problem
            ? <span className="labiia-tool-note labiia-tool-problem" role="alert">{t(`labiia.splitCode.problem.${problem}`)}</span>
            : <span className="labiia-tool-note">{done.size ? t('labiia.splitCode.summary', { name: code.name, count: moving }) : t('labiia.splitCode.nothingMarked')}</span>}
          <button className="secondary" onClick={() => void close()}>{t('labiia.splitCode.cancel')}</button>
          <button disabled={!!problem || done.size === 0 || applying} onClick={() => void apply()}>{t('labiia.splitCode.apply')}</button>
        </div>
      </div>
    </div>
  )
}

function PassageContext({ passage, contents }: { passage: CodePassage; contents: Record<string, string> }) {
  const { t } = useTranslation()
  const { source, selection, text } = passage
  const around = text
    ? codePoints(textAround(source, selection, contents)).context(selection.startPosition, selection.endPosition, CONTEXT_CHARS)
    : null
  return (
    <>
      <h3>{source.name}</h3>
      {selection.surveyCell && <p className="labiia-tool-meta">{cellLabel(source, selection.surveyCell)}</p>}
      {around
        ? <p dir="auto">{readable(source, around.before)}<mark>{readable(source, text)}</mark>{readable(source, around.after)}</p>
        : <p>{t('labiia.splitCode.noText')}</p>}
    </>
  )
}
