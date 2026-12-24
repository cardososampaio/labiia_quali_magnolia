/**
 * "Resolve differences": every passage where the coders differ, one row each,
 * to be decided and written into the open project.
 *
 * The list is taken once, when the window opens, so a decision can be changed
 * after it is written; what the open project has now is read live.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useProjectStore } from '../../stores/project-store'
import { formatTimestamp } from '../../utils/timestamp-parser'
import { openProjectCoder } from '../../components/Analysis/intercoder/load-coders'
import { PassageView } from '../../components/Analysis/intercoder/IntercoderResults'
import {
  matchCodes, surveyCells,
  type CoderProject, type MatchedCode, type MatchedDoc, type Measure, type Segment
} from '../../components/Analysis/intercoder/intercoder-model'
import { GridView } from '../tables/GridView'
import type { ColumnDef, GridState } from '../tables/columns'
import type { GridCellValue } from '../tables/grid-model'
import { keepTabInside } from '../cases/speakers-modal'
import { beforeBulkChange } from '../snapshots/auto'
import { applyDecisions, useOpenCoder } from './apply'
import { divergencesFor, type Divergence } from './divergences'
import { setPendingDecisions, confirmDiscardingDecisions } from './pending'
import { codersOf, finalsFor, moveByWord, passageIndex, placeKey, targetFinder, unionSpans, type Choice, type Target } from './reconcile'
import { coderNames } from './names'

export interface ReconcileProps {
  coders: CoderProject[]
  docs: MatchedDoc[]
  codes: MatchedCode[]
  measure: Measure
  threshold: number
  onClose: () => void
}

interface Decision { choice?: Choice; justification: string }
type Status = 'undecided' | 'pending' | 'done' | 'willCreate' | 'noDocument' | 'textDiffers' | 'noCode'

interface Row {
  d: Divergence
  target: Target
  decision: Decision
  status: Status
}

const EXCERPT = 200
const CONTEXT = 80
const NONE: Decision = { justification: '' }

export function ReconcileDialog({ coders, docs, codes, measure, threshold, onClose }: ReconcileProps) {
  const { t, i18n } = useTranslation()
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const marker = useProjectStore((s) => s.checkoutMarker)
  const userName = usePreferencesStore((s) => s.userName)
  const readOnly = newerFormat || (!!marker && marker.userName !== userName.trim())

  const open = useOpenCoder()
  const [divergences] = useState(() => divergencesFor(coders, docs, codes, measure, threshold))
  const [decisions, setDecisions] = useState<ReadonlyMap<string, Decision>>(new Map())
  const [written, setWritten] = useState<ReadonlyMap<string, string>>(new Map())
  const [createCodes, setCreateCodes] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState('')
  const [bulkChoice, setBulkChoice] = useState('')
  const [bulkReason, setBulkReason] = useState('')
  const dialog = useRef<HTMLDivElement>(null)

  const names = useMemo(() => coderNames(coders), [coders])

  // ── What the open project has ─────────────────────────────────────
  const find = useMemo(() => targetFinder(open, matchCodes([open]), coders), [open, coders])
  const targets = useMemo(() => new Map(divergences.map((d) => [d.id, find(d)])), [divergences, find])
  const here = useMemo(() => {
    const wanted = new Set([...targets.values()].flatMap((x) => (x.codeGuid ? [x.codeGuid] : [])))
    const byGuid = new Map(open.sources.map((s) => [s.guid, s]))
    const indexes = new Map<string, ReturnType<typeof passageIndex>>()
    return (d: Divergence) => {
      const target = targets.get(d.id)!
      const source = target.sourceGuid ? byGuid.get(target.sourceGuid) : undefined
      if (!source || !target.codeGuid) return []
      let index = indexes.get(source.guid)
      if (!index) indexes.set(source.guid, (index = passageIndex(source, open.sourceContents[source.guid] ?? '', wanted)))
      return index(target.codeGuid, d).map((i) => source.selections[i])
    }
  }, [open, targets])

  // ── Rows ──────────────────────────────────────────────────────────
  const rows = useMemo(() => divergences.map((d): Row => {
    const target = targets.get(d.id)!
    const decision = decisions.get(d.id) ?? NONE
    const status = ((): Status => {
      if (target.blocker) return target.blocker
      const { choice } = decision
      if (!choice) return 'undecided'
      if (written.get(d.id) === JSON.stringify(decision)) {
        const finals = new Set((finalsFor(d, choice) ?? []).map(placeKey))
        const now = new Set(here(d).map(placeKey))
        if (finals.size === now.size && [...finals].every((k) => now.has(k))) return 'done'
      }
      if (!target.codeGuid && choice.kind !== 'remove') return createCodes ? 'willCreate' : 'noCode'
      return 'pending'
    })()
    return { d, target, decision, status }
  }), [divergences, targets, decisions, written, here, createCodes])

  const toWrite = useMemo(() => rows.filter((r) => r.status === 'pending' || r.status === 'willCreate'), [rows])
  const decided = rows.reduce((n, r) => n + (r.decision.choice ? 1 : 0), 0)
  const missingCodes = useMemo(
    () => [...new Set(rows.filter((r) => !r.target.blocker && !r.target.codeGuid && r.decision.choice && r.decision.choice.kind !== 'remove').map((r) => r.d.code.path))],
    [rows]
  )

  // With the drawing, not after it: closing asks about the number on screen.
  useLayoutEffect(() => { setPendingDecisions(toWrite.length) }, [toWrite])
  useEffect(() => () => setPendingDecisions(0), [])
  // The keyboard goes to the list, and back to where it was on closing.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const box = dialog.current
    ;(box?.querySelector<HTMLElement>('[role="grid"]') ?? box)?.focus()
    return () => { if (before?.isConnected) before.focus() }
  }, [])

  // ── Words ─────────────────────────────────────────────────────────
  const texts = useMemo(() => new Map<string, string[]>(), [])
  /** The code points of a coder's document, or of an answer in it. */
  const points = (coder: number, doc: MatchedDoc, line: string): string[] => {
    const key = `${coder}|${doc.key}|${line}`
    let found = texts.get(key)
    if (!found) {
      const p = coders[coder]
      const source = p.sources.find((s) => s.guid === doc.members[p.id])
      const text = !source ? '' : line ? surveyCells(source)[line] ?? '' : p.sourceContents[source.guid] ?? ''
      texts.set(key, (found = Array.from(text)))
    }
    return found
  }
  const excerpt = (all: string[], start: number, end: number): string =>
    end - start > EXCERPT ? `${all.slice(start, start + EXCERPT).join('')}…` : all.slice(start, end).join('')
  const timeSpan = (from: number, to: number): string => `${formatTimestamp(from / 1000)} – ${formatTimestamp(to / 1000)}`
  const pageOf = (line: string): string => t('intercoder.page', { n: Number(line.slice(1)) || 1 })
  const describe = (d: Divergence, coder: number, segs: Segment[]): string =>
    segs.map((s) => (s.ch === 'region' ? pageOf(s.line) : s.ch === 'time' ? timeSpan(s.start, s.end) : `“${excerpt(points(coder, d.doc, s.line), s.start, s.end)}”`)).join(' / ')
  const passageText = (d: Divergence): string => {
    if (d.ch === 'region') return pageOf(d.line)
    if (d.ch === 'time') return timeSpan(d.start, d.end)
    return excerpt(points(codersOf(d)[0], d.doc, d.line), d.start, d.end)
  }

  const choiceLabel = (choice: Choice): string =>
    choice.kind === 'coder' ? t('labiia.agreement.choiceCoder', { name: names[choice.coder] })
      : choice.kind === 'union' ? t('labiia.agreement.choiceUnion')
        : choice.kind === 'intersection' ? t('labiia.agreement.choiceIntersection')
          : choice.kind === 'adjusted' ? t('labiia.agreement.choiceAdjusted')
            : t('labiia.agreement.choiceRemove')
  const choices: Choice[] = [
    ...coders.map((_, coder): Choice => ({ kind: 'coder', coder })), { kind: 'union' }, { kind: 'intersection' }, { kind: 'remove' }
  ]
  const choiceNames = choices.map(choiceLabel)
  const choiceNamed = (label: string): Choice | undefined => choices[choiceNames.indexOf(label)]

  // ── Columns ───────────────────────────────────────────────────────
  const statusText = (s: Status): string => t(`labiia.agreement.status.${s}`)
  const text = (id: string, header: () => string, get: (r: Row) => string, width: number, extra: Partial<ColumnDef<Row>> = {}): ColumnDef<Row> =>
    ({ id, header, get, kind: 'text', defaultVisible: true, width, ...extra })
  // The decision and its state come first: they must be in sight on a small
  // screen, where the coders' columns already reach the right edge.
  const columns: ColumnDef<Row>[] = [
    text('document', () => t('intercoder.document'), (r) => r.d.doc.name, 140),
    text('code', () => t('intercoder.code'), (r) => r.d.code.name, 100),
    text('decision', () => t('labiia.agreement.decision'), (r) => (r.decision.choice ? choiceLabel(r.decision.choice) : ''), 210, { editable: !readOnly, options: () => choiceNames }),
    text('status', () => t('labiia.agreement.statusColumn'), (r) => statusText(r.status), 195),
    text('passage', () => t('labiia.agreement.passage'), (r) => passageText(r.d), 200, { long: true }),
    ...coders.map((_, i) => text(`coder-${i}`, () => names[i], (r) => {
      const list = r.d.byCoder[i]
      return !list ? t('labiia.agreement.noDocument') : list.length === 0 ? t('intercoder.notCoded') : describe(r.d, i, list.map((x) => x.seg))
    }, 220, { long: true })),
    text('justification', () => t('labiia.agreement.justification'), (r) => r.decision.justification, 200, { editable: !readOnly, long: true }),
    text('here', () => t('labiia.agreement.here'), (r) => {
      const now = here(r.d)
      if (now.length === 0) return '—'
      if (r.d.ch === 'region') return pageOf(r.d.line)
      return now.map((s) => {
        if (r.d.ch === 'time' && s.timeRange) return timeSpan(s.timeRange.startTime * 1000, s.timeRange.endTime * 1000)
        const source = open.sources.find((x) => x.guid === r.target.sourceGuid)!
        const all = s.surveyCell ? surveyCells(source)[r.d.line] ?? '' : open.sourceContents[source.guid] ?? ''
        return `“${excerpt(Array.from(all), s.startPosition, s.endPosition)}”`
      }).join(' / ')
    }, 200, { long: true })
  ]
  const [look, setLook] = useState<GridState>(() => ({ columnIds: columns.map((c) => c.id), sort: [], filters: {} }))

  // ── Deciding ──────────────────────────────────────────────────────
  const update = (changes: { d: Divergence; choice?: Choice | null; justification?: string }[]): void => {
    if (changes.length === 0) return
    setDecisions((before) => {
      const next = new Map(before)
      for (const { d, choice, justification } of changes) {
        const was = next.get(d.id) ?? NONE
        next.set(d.id, {
          choice: choice === undefined ? was.choice : choice ?? undefined,
          justification: justification ?? was.justification
        })
      }
      return next
    })
  }

  /** A choice for several rows: those it doesn't apply to keep what they had. */
  const decide = (targetRows: Row[], choice: Choice | null): void => {
    const fits = choice === null ? targetRows : targetRows.filter((r) => finalsFor(r.d, choice))
    update(fits.map((r) => ({ d: r.d, choice })))
    const left = targetRows.length - fits.length
    setNotice(left ? t(targetRows.length === 1 ? 'labiia.agreement.unavailable' : 'labiia.agreement.leftAsWere', { count: left }) : '')
  }

  const write = (cells: GridCellValue<Row>[]): void => {
    const reasons: { d: Divergence; justification: string }[] = []
    const chosen = new Map<string, Row[]>()
    for (const cell of cells) {
      if (cell.column.id === 'justification') reasons.push({ d: cell.row.d, justification: cell.value })
      else if (cell.column.id === 'decision' && (cell.value === '' || choiceNamed(cell.value))) {
        chosen.set(cell.value, [...(chosen.get(cell.value) ?? []), cell.row])
      }
    }
    update(reasons)
    for (const [label, list] of chosen) decide(list, choiceNamed(label) ?? null)
  }

  const picked = useMemo(() => rows.filter((r) => selected.has(r.d.id)), [rows, selected])
  const only = picked.length === 1 ? picked[0] : undefined

  const [applying, setApplying] = useState(false)
  const apply = async (): Promise<void> => {
    setApplying(true)
    if (toWrite.length > 1) await beforeBulkChange(t('labiia.snapshots.reason.reconcile'))
    const result = applyDecisions(
      toWrite.map((r) => ({ divergence: r.d, choice: r.decision.choice!, justification: r.decision.justification })),
      coders, openProjectCoder(), createCodes
    )
    setApplying(false)
    if (!result) return
    const done = new Set(result.applied)
    setWritten((before) => new Map([...before, ...toWrite.filter((r) => done.has(r.d.id)).map((r) => [r.d.id, JSON.stringify(r.decision)] as const)]))
    setNotice([
      t('labiia.agreement.written', { count: result.applied.length }),
      result.blocked ? t('labiia.agreement.blocked', { count: result.blocked }) : ''
    ].filter(Boolean).join(' '))
  }

  const close = async (): Promise<void> => {
    if (await confirmDiscardingDecisions()) onClose()
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    // Delete and Backspace here never reach the window behind.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    keepTabInside(e, dialog.current)
    if (e.key === 'Escape' && !(e.target as HTMLElement).closest('.labiia-grid-columns, input, select')) {
      e.stopPropagation()
      void close()
    }
  }

  // ── Limits word by word ───────────────────────────────────────────
  const adjustable = only && only.d.ch === 'text' && !readOnly ? only : undefined
  const limits = (r: Row): { start: number; end: number } => {
    const { choice } = r.decision
    if (choice?.kind === 'adjusted') return choice
    const spans = unionSpans((choice ? finalsFor(r.d, choice) ?? [] : []).map((f) => ({ start: f.startPosition, end: f.endPosition })))
    return spans.length ? { start: spans[0].start, end: spans[spans.length - 1].end } : r.d
  }
  /** Moves one end by a word, keeping the passage in its own stretch: over the
   *  next one, deciding that one would undo this. */
  const move = (r: Row, edge: 'start' | 'end', step: -1 | 1): void => {
    const all = points(codersOf(r.d)[0], r.d.doc, r.d.line)
    const now = limits(r)
    const next = { start: now.start, end: now.end, [edge]: moveByWord(all, now[edge], edge, step) }
    const at = divergences.indexOf(r.d)
    const neighbour = (x: Divergence | undefined): x is Divergence => !!x && x.doc === r.d.doc && x.code === r.d.code && x.ch === 'text' && x.line === r.d.line
    const before = divergences[at - 1]
    const after = divergences[at + 1]
    if (neighbour(before)) next.start = Math.max(next.start, before.end)
    if (neighbour(after)) next.end = Math.min(next.end, after.start)
    if (next.start < next.end && next.start < r.d.end && next.end > r.d.start) update([{ d: r.d, choice: { kind: 'adjusted', start: next.start, end: next.end } }])
  }
  const preview = (r: Row) => {
    const all = points(codersOf(r.d)[0], r.d.doc, r.d.line)
    const removed = r.decision.choice?.kind === 'remove'
    const spans = r.decision.choice && !removed
      ? (finalsFor(r.d, r.decision.choice) ?? []).map((f) => ({ start: f.startPosition, end: f.endPosition })).sort((a, b) => a.start - b.start)
      : []
    const from = Math.max(0, Math.min(r.d.start, ...spans.map((s) => s.start)) - CONTEXT)
    const to = Math.min(all.length, Math.max(r.d.end, ...spans.map((s) => s.end)) + CONTEXT)
    const pieces: JSX.Element[] = []
    let pos = from
    for (const [i, span] of unionSpans(spans).entries()) {
      pieces.push(<span key={`p${i}`}>{all.slice(pos, span.start).join('')}</span>)
      pieces.push(<mark key={`m${i}`} style={markStyle}>{all.slice(span.start, span.end).join('')}</mark>)
      pos = span.end
    }
    pieces.push(<span key="end">{all.slice(pos, to).join('')}</span>)
    return (
      <div dir="auto" style={previewStyle}>
        {from > 0 && '…'}{pieces}{to < all.length && '…'}
      </div>
    )
  }

  const step = (r: Row, edge: 'start' | 'end', by: -1 | 1, key: string) => (
    <button type="button" className="secondary" style={smallStyle} title={t(`labiia.agreement.${key}`)} aria-label={t(`labiia.agreement.${key}`)} onClick={() => move(r, edge, by)}>
      {by < 0 ? '◂' : '▸'}
    </button>
  )

  return createPortal(
    <div className="modal-overlay">
      <div ref={dialog} className="modal" role="dialog" aria-modal="true" aria-labelledby="labiia-reconcile-title" tabIndex={-1} onKeyDown={onKeyDown} style={dialogStyle}>
        <h2 id="labiia-reconcile-title" style={{ margin: 0 }}>{t('labiia.agreement.resolve')}</h2>
        <p style={noteStyle}>{readOnly ? t('labiia.agreement.readOnly') : t('labiia.agreement.resolveIntro', { name: open.fileName })}</p>

        <div style={barStyle}>
          <span style={labelStyle}>{t('labiia.agreement.forSelected', { count: picked.length })}</span>
          <label style={labelStyle}>
            {t('labiia.agreement.decision')}
            <select value={bulkChoice} onChange={(e) => setBulkChoice(e.target.value)} style={inputStyle} disabled={readOnly}>
              <option value="">{t('labiia.agreement.choiceNone')}</option>
              {choiceNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button type="button" className="secondary" disabled={readOnly || picked.length === 0} onClick={() => decide(picked, choiceNamed(bulkChoice) ?? null)}>
            {t('labiia.agreement.set')}
          </button>
          <label style={{ ...labelStyle, flex: 1 }}>
            {t('labiia.agreement.justification')}
            <input type="text" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} style={{ ...inputStyle, flex: 1 }} disabled={readOnly} />
          </label>
          <button type="button" className="secondary" disabled={readOnly || picked.length === 0} onClick={() => update(picked.map((r) => ({ d: r.d, justification: bulkReason })))}>
            {t('labiia.agreement.setJustification')}
          </button>
        </div>

        {notice && <p role="status" style={noteStyle}>{notice}</p>}

        <div style={{ flex: 1, minHeight: 0 }}>
          <GridView
            key={i18n.language}
            rows={rows}
            columns={columns}
            rowKey={rowKey}
            state={look}
            onStateChange={setLook}
            selectedKeys={selected}
            onSelectionChange={setSelected}
            onEditCell={readOnly ? undefined : (row, column, value) => write([{ row, column, value }])}
            onPasteCells={readOnly ? undefined : write}
            label={t('labiia.agreement.resolve')}
            emptyText={t('labiia.agreement.noDifferences')}
          />
        </div>

        <div style={detailStyle}>
          {!only && <p style={noteStyle}>{t('labiia.agreement.selectOne')}</p>}
          {only && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${coders.length}, minmax(200px, 1fr))`, gap: 8 }}>
                {coders.map((coder, i) => only.d.byCoder[i] && (
                  <div key={i} style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 11, marginBottom: 4 }}>{names[i]}</div>
                    <PassageView
                      coder={coder}
                      doc={only.d.doc}
                      passage={{ ...only.d, first: [], second: [], agreed: false }}
                      segs={only.d.byCoder[i]!.map((x) => x.seg)}
                      colour={only.d.code.color || '#888'}
                    />
                  </div>
                ))}
              </div>
              {adjustable && (
                <>
                  <div style={{ ...barStyle, marginTop: 8 }}>
                    <span style={{ ...labelStyle, fontWeight: 600 }}>{t('labiia.agreement.outcome')}</span>
                    <span style={labelStyle}>{t('labiia.agreement.start')} {step(adjustable, 'start', -1, 'startBack')}{step(adjustable, 'start', 1, 'startForward')}</span>
                    <span style={labelStyle}>{t('labiia.agreement.end')} {step(adjustable, 'end', -1, 'endBack')}{step(adjustable, 'end', 1, 'endForward')}</span>
                    {adjustable.decision.choice?.kind === 'remove' && <span style={labelStyle}>{t('labiia.agreement.willRemove')}</span>}
                  </div>
                  {preview(adjustable)}
                </>
              )}
            </>
          )}
        </div>

        <div style={barStyle}>
          <span role="status" style={noteStyle}>{t('labiia.agreement.progress', { decided, total: rows.length, pending: toWrite.length })}</span>
          {missingCodes.length > 0 && (
            <label style={labelStyle}>
              <input type="checkbox" checked={createCodes} onChange={(e) => setCreateCodes(e.target.checked)} />
              {t('labiia.agreement.createCodes', { names: missingCodes.join(', ') })}
            </label>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" className="secondary" onClick={() => void close()}>{t('common.close')}</button>
          <button type="button" disabled={readOnly || toWrite.length === 0 || applying} onClick={() => void apply()}>{t('labiia.agreement.write')}</button>
        </div>
      </div>
    </div>,
    document.body
  )
}

const rowKey = (r: Row): string => r.d.id

const dialogStyle: CSSProperties = { width: '96vw', maxWidth: 1600, height: '92vh', maxHeight: '92vh', display: 'flex', flexDirection: 'column', gap: 8 }
const barStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }
const labelStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-secondary)', margin: 0 }
const inputStyle: CSSProperties = { fontSize: 11, maxWidth: '100%' }
const noteStyle: CSSProperties = { fontSize: 11, color: 'var(--text-secondary)', margin: 0 }
const smallStyle: CSSProperties = { fontSize: 11, padding: '2px 9px' }
const detailStyle: CSSProperties = { maxHeight: '30%', minHeight: 48, overflow: 'auto', borderTop: '1px solid var(--border-color)', paddingTop: 8, flexShrink: 0 }
const previewStyle: CSSProperties = { fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--text-secondary)', marginTop: 4 }
const markStyle: CSSProperties = { background: 'color-mix(in srgb, var(--accent) 30%, transparent)', color: 'var(--text-primary)', borderRadius: 2 }
