/**
 * "Repetir codificação": the places where the words of a code's passages
 * appear again, each with its context, ticked by the researcher and coded in
 * one step. The search runs by itself, in slices, and can be given up; a
 * place can be seen in its document without losing what was ticked.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { QueryResult } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useSurveyViewStore } from '../../stores/survey-view-store'
import { useModal } from '../cases/speakers-modal'
import type { CodeToolProps } from '../code-tools/CodeToolDialogs'
import { codeResults } from '../text-match/code-results'
import { useFixedRows } from '../split-code/fixed-rows'
import { cellLabel, textAround } from '../split-code/passages'
import { DEFAULT_OPTIONS, findRepeats, type Repeat, type RepeatOptions, type Repeats } from './find'
import '../split-code/tool-list.css'
import './repeat-coding.css'

export const ROW_HEIGHT = 30
const SIDE_CHARS = 90

type Item = { group: number; ids: string[] } | { repeat: Repeat }
/** A click on a box leaves the keyboard with the list. */
const keepFocus = (e: MouseEvent<HTMLElement>): void => {
  e.preventDefault()
  e.currentTarget.closest<HTMLElement>('[role="grid"]')?.focus({ preventScroll: true })
}
const keyOf = (item: Item): string => ('repeat' in item ? item.repeat.id : `g${item.group}`)

export function RepeatCodingDialog({ codeGuid, onClose }: CodeToolProps) {
  const { t } = useTranslation()
  const code = useCodeStore((s) => s.findCode(codeGuid))
  const [options, setOptions] = useState<RepeatOptions>(DEFAULT_OPTIONS)
  const [again, setAgain] = useState(0)
  const [result, setResult] = useState<Repeats | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>({ done: 0, total: 0 })
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const [grouped, setGrouped] = useState(true)
  const [current, setCurrent] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [peeking, setPeeking] = useState(false)
  const giveUp = useRef<() => void>(() => {})

  useEffect(() => {
    let over = false
    giveUp.current = () => { over = true; setProgress(null) }
    setResult(null)
    setMarked(new Set())
    setMessage('')
    setProgress({ done: 0, total: 0 })
    // A moment for the typing of a number to finish.
    const timer = setTimeout(() => {
      const { sources, sourceContents } = useDocumentStore.getState()
      void findRepeats(codeGuid, sources, sourceContents, options, {
        onProgress: (done, total) => { if (!over) setProgress({ done, total }) },
        cancelled: () => over
      }).then((found) => {
        if (over) return
        setProgress(null)
        setResult(found)
      })
    }, 200)
    return () => { over = true; clearTimeout(timer) }
  }, [codeGuid, options, again])

  const items = useMemo((): Item[] => {
    if (!result) return []
    if (!grouped) return result.repeats.map((repeat) => ({ repeat }))
    const by = result.origins.map((): Repeat[] => [])
    for (const repeat of result.repeats) by[repeat.origin].push(repeat)
    return by.flatMap((list, group): Item[] => (list.length ? [{ group, ids: list.map((r) => r.id) }, ...list.map((repeat) => ({ repeat }))] : []))
  }, [result, grouped])
  const indexOf = useMemo(() => new Map(items.map((item, i) => [keyOf(item), i])), [items])
  const at = indexOf.get(current ?? '') ?? 0
  const rows = useFixedRows(items.length, ROW_HEIGHT)
  const { reveal } = rows
  useEffect(() => { if (current !== null) reveal(at) }, [current, at, reveal])

  const close = async (): Promise<void> => {
    if (marked.size && !(await window.api.askConfirm(t('labiia.repeatCoding.discard'), t('labiia.repeatCoding.discardButton')))) return
    onClose()
  }
  const modal = useModal(() => void close())
  if (!code) return null

  const set = (ids: readonly string[], on: boolean): void => setMarked((before) => {
    const next = new Set(before)
    for (const id of ids) { if (on) next.add(id); else next.delete(id) }
    return next
  })
  const allMarked = (ids: readonly string[]): boolean => ids.every((id) => marked.has(id))
  const toggle = (item: Item): void => {
    const ids = 'repeat' in item ? [item.repeat.id] : item.ids
    set(ids, !allMarked(ids))
  }

  const open = (repeat: Repeat): void => {
    const { source, surveyCell } = repeat.space
    if (surveyCell) {
      const view = useSurveyViewStore.getState()
      view.setView(source.guid, 'respondent', surveyCell.respondentId)
      view.setScrollTarget({ surveyGuid: source.guid, ...surveyCell })
    }
    useDocumentStore.getState().viewDocumentAt(source.guid, repeat.start, repeat.end)
    setPeeking(true)
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || items.length === 0) return
    const move = (i: number): void => setCurrent(keyOf(items[Math.max(0, Math.min(items.length - 1, i))]))
    const item = items[at]
    if (e.key === 'ArrowDown') move(current === null ? 0 : at + 1)
    else if (e.key === 'ArrowUp') move(at - 1)
    else if (e.key === 'PageDown') move(at + rows.pageSize)
    else if (e.key === 'PageUp') move(at - rows.pageSize)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(items.length - 1)
    else if (e.key === ' ') { setCurrent(keyOf(item)); toggle(item) }
    else if (e.key === 'Enter' && 'repeat' in item) open(item.repeat)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const apply = (): void => {
    if (!result || marked.size === 0) return
    const { sources, sourceContents } = useDocumentStore.getState()
    const now = new Map(sources.map((s) => [s.guid, s]))
    const results: QueryResult[] = []
    let changed = 0
    for (const r of result.repeats) {
      if (!marked.has(r.id)) continue
      const source = now.get(r.space.source.guid)
      // A text edited since the search: the place may no longer say this.
      if (!source || textAround(source, r.space, sourceContents) !== r.space.text) { changed++; continue }
      results.push({
        sourceGuid: source.guid, sourceName: source.name, selectionGuid: `repeat-${r.id}`, startPosition: r.start, endPosition: r.end,
        matchedText: r.space.text.slice(r.from, r.to), contextBefore: '', contextAfter: '', matchedCodes: [], surveyCell: r.space.surveyCell
      })
    }
    const coded = codeResults(results, codeGuid)
    if (results.length && !coded) return
    setResult({ ...result, repeats: result.repeats.filter((r) => !marked.has(r.id)) })
    setMarked(new Set())
    setMessage([
      t('labiia.repeatCoding.coded', { count: coded }),
      changed ? t('labiia.repeatCoding.changed', { count: changed }) : ''
    ].filter(Boolean).join(' '))
  }

  const number = (key: 'minWords' | 'minChars', label: string) => (
    <input
      type="number"
      min={1}
      max={999}
      value={options[key]}
      aria-label={label}
      onChange={(e) => {
        const value = Math.max(1, Math.min(999, Math.floor(Number(e.target.value)) || 1))
        if (value !== options[key]) setOptions({ ...options, [key]: value })
      }}
    />
  )

  const empty = !result ? '' : result.repeats.length ? '' : t(result.origins.length ? 'labiia.repeatCoding.none' : 'labiia.repeatCoding.noWords')

  return (
    <>
      <div className="modal-overlay" style={{ zIndex: 950, display: peeking ? 'none' : undefined }}>
        <div className="modal labiia-tool" role="dialog" aria-modal="true" aria-labelledby="labiia-repeat-title" {...modal}>
          <h2 id="labiia-repeat-title">{t('labiia.repeatCoding.title', { name: code.name })}</h2>
          <p className="labiia-tool-note">{t('labiia.repeatCoding.intro')}</p>

          <div className="labiia-tool-options">
            <label>
              <input type="checkbox" checked={options.caseSensitive} onChange={(e) => setOptions({ ...options, caseSensitive: e.target.checked })} />
              {t('labiia.repeatCoding.caseSensitive')}
            </label>
            <label>
              <input type="checkbox" checked={options.ignoreAccents} onChange={(e) => setOptions({ ...options, ignoreAccents: e.target.checked })} />
              {t('labiia.repeatCoding.ignoreAccents')}
            </label>
            <span>
              {t('labiia.repeatCoding.atLeast')} {number('minWords', t('labiia.repeatCoding.minWords'))} {t('labiia.repeatCoding.words')}{' '}
              {number('minChars', t('labiia.repeatCoding.minChars'))} {t('labiia.repeatCoding.chars')}
            </span>
            <label>
              <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
              {t('labiia.repeatCoding.grouped')}
            </label>
          </div>

          <div className="labiia-tool-options">
            {progress ? (
              <>
                <span role="status">{t('labiia.repeatCoding.searching', { done: progress.done, total: progress.total })}</span>
                <button type="button" className="secondary labiia-tool-small" onClick={() => giveUp.current()}>{t('labiia.repeatCoding.stop')}</button>
              </>
            ) : (
              <>
                <span role="status">
                  {result ? t('labiia.repeatCoding.found', { count: result.repeats.length }) : t('labiia.repeatCoding.stopped')}
                </span>
                {!!result?.tooShort && <span className="labiia-tool-note">{t('labiia.repeatCoding.tooShort', { count: result.tooShort })}</span>}
                <button type="button" className="secondary labiia-tool-small" onClick={() => setAgain(again + 1)}>{t('labiia.repeatCoding.again')}</button>
                {!!result?.repeats.length && (
                  <>
                    <button type="button" className="secondary labiia-tool-small" onClick={() => set(result.repeats.map((r) => r.id), true)}>{t('labiia.repeatCoding.markAll')}</button>
                    <button type="button" className="secondary labiia-tool-small" disabled={!marked.size} onClick={() => setMarked(new Set())}>{t('labiia.repeatCoding.markNone')}</button>
                  </>
                )}
              </>
            )}
            <span className="labiia-tool-status">{marked.size ? t('labiia.repeatCoding.marked', { count: marked.size }) : t('labiia.repeatCoding.markedNone')}</span>
          </div>

          <div className="labiia-tool-body">
            <div
              ref={rows.ref}
              className="labiia-tool-list"
              role="grid"
              tabIndex={0}
              data-first
              aria-label={t('labiia.repeatCoding.list')}
              aria-multiselectable="true"
              aria-rowcount={items.length}
              aria-activedescendant={items[at] ? `labiia-repeat-${keyOf(items[at])}` : undefined}
              onKeyDown={onKeyDown}
            >
              <div className="labiia-tool-rows" role="rowgroup" style={{ height: rows.height }}>
                {rows.indexes.map((i) => {
                  const item = items[i]
                  if (!item) return null
                  const key = keyOf(item)
                  const common = {
                    id: `labiia-repeat-${key}`,
                    role: 'row',
                    'aria-rowindex': i + 1,
                    style: { top: i * ROW_HEIGHT, height: ROW_HEIGHT },
                    onClick: () => setCurrent(key)
                  }
                  if (!('repeat' in item)) {
                    const origin = result!.origins[item.group]
                    const all = allMarked(item.ids)
                    return (
                      <div key={key} {...common} className={`labiia-tool-row labiia-repeat-group${i === at ? ' current' : ''}`}>
                        <strong role="gridcell" className="labiia-tool-cut" title={origin.text} dir="auto">“{origin.text}”</strong>
                        <span role="gridcell" className="labiia-tool-meta">{t('labiia.repeatCoding.places', { count: item.ids.length })}</span>
                        <button type="button" tabIndex={-1} className="secondary labiia-tool-small" onClick={() => set(item.ids, !all)}>
                          {t(all ? 'labiia.repeatCoding.unmarkGroup' : 'labiia.repeatCoding.markGroup')}
                        </button>
                      </div>
                    )
                  }
                  const { repeat } = item
                  const { text, source, surveyCell } = repeat.space
                  const before = text.slice(Math.max(0, repeat.from - SIDE_CHARS), repeat.from).replace(/\s+/g, ' ')
                  const after = text.slice(repeat.to, repeat.to + SIDE_CHARS).replace(/\s+/g, ' ')
                  const found = text.slice(repeat.from, repeat.to).replace(/\s+/g, ' ')
                  const where = [source.name, surveyCell ? cellLabel(source, surveyCell) : ''].filter(Boolean).join(' · ')
                  return (
                    <div key={key} {...common} aria-selected={marked.has(repeat.id)} className={`labiia-tool-row${i === at ? ' current' : ''}`}>
                      <label role="gridcell" className="labiia-repeat-check" onMouseDown={keepFocus}>
                        <input
                          type="checkbox"
                          tabIndex={-1}
                          checked={marked.has(repeat.id)}
                          aria-label={t('labiia.repeatCoding.mark', { text: found, document: where })}
                          onChange={(e) => set([repeat.id], e.target.checked)}
                        />
                      </label>
                      <div role="gridcell" className="labiia-repeat-side before" title={`${before}${found}${after}`}><span dir="auto">{before}</span></div>
                      <div role="gridcell" className="labiia-repeat-found" title={found}><span className="labiia-tool-cut" dir="auto">{found}</span></div>
                      <div role="gridcell" className="labiia-repeat-side" title={`${before}${found}${after}`}><span dir="auto">{after}</span></div>
                      <div role="gridcell" className="labiia-repeat-where" title={where}><span className="labiia-tool-cut">{where}</span></div>
                      <div role="gridcell" className="labiia-repeat-open">
                        <button type="button" tabIndex={-1} className="secondary labiia-tool-small" onClick={() => open(repeat)}>{t('labiia.repeatCoding.open')}</button>
                      </div>
                    </div>
                  )
                })}
              </div>
              {empty && <div className="labiia-tool-empty">{empty}</div>}
            </div>
          </div>

          <div className="modal-actions">
            <span className="labiia-tool-note" role="status">{message}</span>
            <button className="secondary" onClick={() => void close()}>{t('labiia.repeatCoding.close')}</button>
            <button disabled={marked.size === 0} onClick={apply}>{marked.size ? t('labiia.repeatCoding.apply', { count: marked.size }) : t('labiia.repeatCoding.applyNone')}</button>
          </div>
        </div>
      </div>
      {peeking && (
        <div className="labiia-repeat-peek" role="dialog" aria-label={t('labiia.repeatCoding.title', { name: code.name })}>
          <span>{t('labiia.repeatCoding.title', { name: code.name })} · {t('labiia.repeatCoding.marked', { count: marked.size })}</span>
          <button autoFocus onClick={() => setPeeking(false)}>{t('labiia.repeatCoding.back')}</button>
          <button className="secondary" onClick={() => void close()}>{t('labiia.repeatCoding.close')}</button>
        </div>
      )}
    </>
  )
}
