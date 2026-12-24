/**
 * "Histórico": one timeline of everything done in the project (the history
 * of the codes and every other operation, see history/timeline.ts), with who
 * did it and a justification the researcher can write at any time, and the
 * project's restore points. It can be filtered and exported; opened from a
 * code's menu, it starts on what concerns that code.
 */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../stores/code-store'
import { useProjectStore } from '../stores/project-store'
import { usePreferencesStore } from '../stores/preferences-store'
import { type HistoryAction, HISTORY_ACTIONS, codeRelations, flattenWithPaths } from './code-history-model'
import { closeCodeHistory, setHistoryEnabled, setJustification, useCodeHistory, useCodeHistoryDialog } from './code-history-store'
import { exportHistoryCsv, exportHistoryMarkdown } from './code-history-export'
import { useLabiiaState } from './state/store'
import { justifyEvent } from './state/edit'
import { eventScopeLabel } from './history/describe'
import {
  type TimelineFilters, type TimelineItem, type TimelineScope, NO_FILTERS,
  buildTimeline, dayLabel, filterTimeline, groupByDay, timeLabel, timelineColumns
} from './history/timeline'
import { ExportTableButton } from './tables/ExportTableButton'
import { RestorePointsView } from './snapshots/RestorePointsView'
import { ROW_BOX, useWindowedRows } from './windowed-rows'
import { useModal } from './cases/speakers-modal'
import './code-history.css'

export function CodeHistoryDialog() {
  const open = useCodeHistoryDialog((s) => s.open)
  if (!open) return null
  return <HistoryWindow />
}

type Tab = 'timeline' | 'points'
const TABS: Tab[] = ['timeline', 'points']

function HistoryWindow() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('timeline')
  const tabsRef = useRef<HTMLDivElement>(null)
  const modal = useModal(closeCodeHistory)

  const onTabKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = TABS[(TABS.indexOf(tab) + 1) % TABS.length]
    setTab(next)
    tabsRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus()
  }

  return (
    <div className="modal-overlay" onClick={closeCodeHistory}>
      <div {...modal} className="modal labiia-history" role="dialog" aria-modal="true" aria-label={t('labiia.codeHistory.title')} onClick={(e) => e.stopPropagation()}>
        <h2>{t('labiia.codeHistory.title')}</h2>
        <div className="labiia-history-tabs" role="tablist" aria-label={t('labiia.codeHistory.title')} ref={tabsRef} onKeyDown={onTabKey}>
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`labiia-history-tab-${id}`}
              data-tab={id}
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              {t(id === 'timeline' ? 'labiia.timeline.tab' : 'labiia.snapshots.title')}
            </button>
          ))}
        </div>
        {tab === 'timeline' ? <Timeline /> : <Points />}
      </div>
    </div>
  )
}

function Points() {
  const { t } = useTranslation()
  return (
    <div className="labiia-history-panel" role="tabpanel" aria-labelledby="labiia-history-tab-points">
      <RestorePointsView onRestored={closeCodeHistory} />
      <div className="modal-actions">
        <button type="button" onClick={closeCodeHistory}>{t('labiia.codeHistory.close')}</button>
      </div>
    </div>
  )
}

function Timeline() {
  const { t, i18n } = useTranslation()
  const initialCode = useCodeHistoryDialog((s) => s.codeGuid)
  const history = useCodeHistory()
  const events = useLabiiaState((s) => s.events)
  const codes = useCodeStore((s) => s.codes)
  const projectName = useProjectStore((s) => s.name)
  const readOnly = useReadOnly()
  const [codeGuid, setCodeGuid] = useState<string | undefined>(initialCode)
  const [includeSubcodes, setIncludeSubcodes] = useState(false)
  const [filters, setFilters] = useState<TimelineFilters>(NO_FILTERS)
  const [newestFirst, setNewestFirst] = useState(true)
  const [busy, setBusy] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const set = (part: Partial<TimelineFilters>) => setFilters((f) => ({ ...f, ...part }))

  // The code's name as it is now; a code that no longer exists keeps the
  // last name its history recorded.
  const flat = useMemo(() => (codeGuid ? flattenWithPaths(codes) : null), [codeGuid, codes])
  const codeName = useMemo(() => {
    if (!codeGuid) return ''
    const current = flat?.get(codeGuid)
    if (current) return current.code.name
    return [...history.entries].reverse().find((e) => e.codeGuid === codeGuid)?.codeName ?? ''
  }, [codeGuid, flat, history.entries])
  const hasSubcodes = !!codeGuid && (flat?.get(codeGuid)?.code.children.length ?? 0) > 0

  // Filtered on one code, each line says how it concerns that code.
  const focus = useMemo(() => {
    if (!codeGuid) return undefined
    const codeGuids = new Set([codeGuid])
    const self = includeSubcodes ? flat?.get(codeGuid) : undefined
    if (self) for (const g of flattenWithPaths(self.code.children ?? []).keys()) codeGuids.add(g)
    return { relationOf: codeRelations(history, codeGuid, codes, { includeSubcodes }), codeGuids }
  }, [codeGuid, includeSubcodes, flat, history, codes])

  const items = useMemo(() => buildTimeline(history, events, t, i18n.language, focus), [history, events, t, i18n.language, focus])
  const people = useMemo(() => [...new Set(items.map((i) => i.user))].sort((a, b) => a.localeCompare(b)), [items])
  const scopes = useMemo(() => [...new Set(items.map((i) => i.scope))], [items])
  const shown = useMemo(() => {
    const list = filterTimeline(items, filters)
    return newestFirst ? list.reverse() : list
  }, [items, filters, newestFirst])
  const rows = useMemo(() => groupByDay(shown), [shown])
  const windowed = useWindowedRows(rows.length, 48)

  // A new filter shows its first entries.
  useEffect(() => {
    if (wrapRef.current) wrapRef.current.scrollTop = 0
  }, [filters, newestFirst, codeGuid])

  const toggleEnabled = async () => {
    if (history.enabled && !(await window.api.askConfirm(t('labiia.codeHistory.pauseConfirm')))) return
    setHistoryEnabled(!history.enabled)
  }

  // Busy buttons stay enabled, so that the keyboard stays on them.
  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try { await fn() } finally { setBusy(false) }
  }

  const scopeLabel = (s: TimelineScope) => (s === 'code' ? t('labiia.timeline.codes') : eventScopeLabel(s, t))
  const filtering = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)

  return (
    <div className="labiia-history-panel" role="tabpanel" aria-labelledby="labiia-history-tab-timeline">
      <p className="labiia-history-intro">{t('labiia.timeline.intro')}</p>

      <label className="labiia-history-switch">
        <input type="checkbox" checked={history.enabled} disabled={readOnly} onChange={() => void toggleEnabled()} />
        <span>{t('labiia.codeHistory.enabled')}</span>
      </label>
      {!history.enabled && <p className="labiia-history-paused">{t('labiia.codeHistory.pausedNotice')}</p>}

      <div className="labiia-history-filters">
        <input
          type="search"
          value={filters.query}
          placeholder={t('labiia.timeline.search')}
          aria-label={t('labiia.timeline.search')}
          onChange={(e) => set({ query: e.target.value })}
        />
        <select
          value={filters.scope}
          aria-label={t('labiia.timeline.filterScope')}
          onChange={(e) => {
            const scope = e.target.value as TimelineScope | ''
            set({ scope, ...(scope && scope !== 'code' ? { action: '' as const } : {}) })
          }}
        >
          <option value="">{t('labiia.timeline.allScopes')}</option>
          {scopes.map((s) => <option key={s} value={s}>{scopeLabel(s)}</option>)}
        </select>
        {(!filters.scope || filters.scope === 'code') && (
          <select value={filters.action} onChange={(e) => set({ action: e.target.value as HistoryAction | '' })} aria-label={t('labiia.codeHistory.filterAction')}>
            <option value="">{t('labiia.codeHistory.allActions')}</option>
            {HISTORY_ACTIONS.map((a) => <option key={a} value={a}>{t(`labiia.codeHistory.action.${a}`)}</option>)}
          </select>
        )}
        <select
          value={filters.user === null ? '' : `=${filters.user}`}
          aria-label={t('labiia.timeline.filterPerson')}
          onChange={(e) => set({ user: e.target.value ? e.target.value.slice(1) : null })}
        >
          <option value="">{t('labiia.timeline.everyone')}</option>
          {people.map((p) => <option key={p} value={`=${p}`}>{p || '—'}</option>)}
        </select>
        <label className="labiia-history-date">
          <span>{t('labiia.timeline.from')}</span>
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="labiia-history-date">
          <span>{t('labiia.timeline.to')}</span>
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <select value={newestFirst ? 'new' : 'old'} onChange={(e) => setNewestFirst(e.target.value === 'new')} aria-label={t('labiia.codeHistory.order')}>
          <option value="new">{t('labiia.codeHistory.newestFirst')}</option>
          <option value="old">{t('labiia.codeHistory.oldestFirst')}</option>
        </select>
        {filtering && (
          <button type="button" className="secondary" onClick={() => setFilters(NO_FILTERS)}>{t('labiia.timeline.clear')}</button>
        )}
        {codeGuid && (
          <span className="labiia-history-chip">
            {t('labiia.codeHistory.onlyCode', { name: codeName || '…' })}
            <button type="button" className="labiia-history-chip-x" onClick={() => setCodeGuid(undefined)} title={t('labiia.codeHistory.showAll')} aria-label={t('labiia.codeHistory.showAll')}>×</button>
          </span>
        )}
        {hasSubcodes && (
          <label className="labiia-history-sub">
            <input type="checkbox" checked={includeSubcodes} onChange={(e) => setIncludeSubcodes(e.target.checked)} />
            <span>{t('labiia.codeHistory.includeSubcodes')}</span>
          </label>
        )}
      </div>

      <div className="labiia-history-muted" role="status">{t('labiia.timeline.shown', { count: shown.length })}</div>
      <div className="labiia-history-table-wrap" ref={wrapRef}>
        {items.length === 0 ? (
          <p className="labiia-history-empty">{t('labiia.timeline.empty')}</p>
        ) : shown.length === 0 ? (
          <p className="labiia-history-empty">{t('labiia.codeHistory.noMatch')}</p>
        ) : (
          <div className="labiia-timeline" role="table" aria-label={t('labiia.codeHistory.title')} aria-rowcount={rows.length + 1}>
            <div className="labiia-timeline-row labiia-timeline-head" role="row" aria-rowindex={1}>
              <span role="columnheader">{t('labiia.timeline.column.time')}</span>
              <span role="columnheader">{t('labiia.codeHistory.column.user')}</span>
              <span role="columnheader">{t('labiia.timeline.column.what')}</span>
              <span role="columnheader">{t('labiia.timeline.column.target')}</span>
              <span role="columnheader">{t('labiia.codeHistory.column.change')}</span>
              <span role="columnheader">{t('labiia.codeHistory.column.justification')}</span>
            </div>
            <div ref={windowed.listRef} role="rowgroup">
              <div style={{ height: windowed.before }} aria-hidden="true" />
              {windowed.indexes.map((i) => {
                const row = rows[i]
                return (
                  <div key={row.key} ref={windowed.rowRef(i)} style={ROW_BOX} role="presentation">
                    {row.type === 'day' ? (
                      <div className="labiia-timeline-day" role="row" aria-rowindex={i + 2}>
                        <span role="cell" aria-colspan={6}>{dayLabel(row.at)}</span>
                      </div>
                    ) : (
                      <TimelineLine item={row.item} rowIndex={i + 2} focusGuid={codeGuid} readOnly={readOnly} onPickCode={setCodeGuid} />
                    )}
                  </div>
                )
              })}
              <div style={{ height: windowed.after }} aria-hidden="true" />
            </div>
          </div>
        )}
      </div>

      <div className="modal-actions">
        <ExportTableButton
          disabled={shown.length === 0}
          getTable={() => ({
            rows: shown,
            columns: timelineColumns(t),
            title: `${t('labiia.codeHistory.title')} — ${projectName}`,
            fileName: `${projectName} - ${t('labiia.codeHistory.title')}`
          })}
        />
        <button type="button" className="secondary" aria-disabled={busy || undefined} disabled={history.entries.length === 0} onClick={() => void run(() => exportHistoryCsv(history, projectName))}>
          {t('labiia.codeHistory.exportCsv')}
        </button>
        <button type="button" className="secondary" aria-disabled={busy || undefined} disabled={history.entries.length === 0} onClick={() => void run(() => exportHistoryMarkdown(history, projectName, codes))}>
          {t('labiia.codeHistory.exportReport')}
        </button>
        <button type="button" onClick={closeCodeHistory}>{t('labiia.codeHistory.close')}</button>
      </div>
    </div>
  )
}

/** A project saved by a newer version, or in use by someone else. */
function useReadOnly(): boolean {
  const newer = useProjectStore((s) => !!s.newerFormat)
  const holder = useProjectStore((s) => s.checkoutMarker?.userName)
  const userName = usePreferencesStore((s) => s.userName.trim())
  return newer || (holder !== undefined && holder !== userName)
}

const TimelineLine = memo(function TimelineLine({ item, rowIndex, focusGuid, readOnly, onPickCode }: {
  item: TimelineItem
  rowIndex: number
  focusGuid?: string
  readOnly: boolean
  onPickCode: (guid: string) => void
}) {
  const { t } = useTranslation()
  // Filtered on one code, the start of the record says where it already was.
  const existed = focusGuid ? item.codes?.find((c) => c.guid === focusGuid) : undefined
  return (
    <div className={item.undone ? 'labiia-timeline-row labiia-timeline-undo' : 'labiia-timeline-row'} role="row" aria-rowindex={rowIndex}>
      <span role="cell" className="labiia-history-when">{timeLabel(item.at)}</span>
      <span role="cell">{item.user || '—'}</span>
      <span role="cell">
        <span className={`labiia-history-action labiia-history-action-${item.action ?? item.scope}`}>{item.what}</span>
        {item.origin && <span className="labiia-history-muted">{item.origin}</span>}
      </span>
      <span role="cell">
        {item.scope === 'code' && item.codeGuid ? (
          <button type="button" className="labiia-history-link" title={t('labiia.codeHistory.filterThisCode')} onClick={() => onPickCode(item.codeGuid!)}>
            {item.target}
          </button>
        ) : item.target}
        {item.path && item.path !== item.target && <span className="labiia-history-muted">{item.path}</span>}
        {existed && <span>{t('labiia.codeHistory.alreadyExisted', { path: existed.path })}</span>}
        {/* The list of every code belongs to the whole history, not to one code's. */}
        {item.codes && !focusGuid && (
          <details>
            <summary>{item.details}</summary>
            <ul className="labiia-history-codes">{item.codes.map((c) => <li key={c.guid}>{c.path}</li>)}</ul>
          </details>
        )}
      </span>
      <span role="cell">
        <span className="labiia-history-change">{item.change}</span>
        {!item.codes && item.details && <span className="labiia-history-muted">{item.details}</span>}
      </span>
      <span role="cell">
        <Justification item={item} readOnly={readOnly} />
      </span>
    </div>
  )
})

function Justification({ item, readOnly }: { item: TimelineItem; readOnly: boolean }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(item.justification)
  const pending = useRef({ id: item.id, scope: item.scope, draft, saved: item.justification })
  pending.current = { id: item.id, scope: item.scope, draft, saved: item.justification }
  const save = () => {
    const now = pending.current
    if (now.draft === now.saved) return
    now.saved = now.draft
    if (now.scope === 'code') setJustification(now.id, now.draft)
    else justifyEvent(now.id, now.draft)
  }
  // A line scrolled out of the list is taken down without losing focus
  // first: what was typed in it is saved then.
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => () => saveRef.current(), [])
  return (
    <textarea
      className="labiia-history-why"
      rows={1}
      value={draft}
      readOnly={readOnly}
      placeholder={readOnly ? '' : t('labiia.codeHistory.justificationPlaceholder')}
      aria-label={t('labiia.timeline.justificationOf', { what: [item.what, item.target].filter(Boolean).join(' ') })}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
    />
  )
}
