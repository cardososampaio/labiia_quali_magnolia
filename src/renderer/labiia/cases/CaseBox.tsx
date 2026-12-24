/**
 * The body of a Case box in the Document Selector: how it chooses, the list
 * of cases, and how far the choice reaches. Choosing by characteristic uses
 * the controls of the Characteristic box, given only what cases have.
 */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DNode } from '../../utils/document-graph'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { useLabiiaState } from '../state/store'
import type { LabiiaAnalysisData } from '../system-codes/analysis-data'
import { currentCaseData } from './current'
import { nameKey } from './edit'
import type { CaseMode } from './graph'

export const CASE_BOX_W = 170
export const CASES_MIME = 'application/x-labiia-cases'

const MODE_H = 22
const LINE_H = 14
const SEARCH_H = 20
const ROW_H = 16
const LIST_H = ROW_H * 6
/** Rows drawn above and below the ones in sight. */
const SPARE = 4

/** The project's cases, as given by the window or read from the project. */
export function useCaseData(given?: LabiiaAnalysisData): LabiiaAnalysisData {
  // Subscribed so that a new or renamed case is drawn at once.
  useCodeStore((s) => s.codes)
  useDocumentStore((s) => s.sources)
  useTagStore((s) => s.tags)
  useLabiiaState((s) => s.data)
  return given ?? currentCaseData()
}

/** The guids of the cases in a drag from the cases panel. */
export function droppedCases(e: React.DragEvent): string[] {
  try {
    const dragged = JSON.parse(e.dataTransfer.getData(CASES_MIME) || '[]') as { guid?: unknown }[]
    return Array.isArray(dragged) ? dragged.flatMap((c) => (typeof c?.guid === 'string' ? [c.guid] : [])) : []
  } catch {
    return []
  }
}

/** The characteristics that some case has, with their attributes. */
export function valuesOfCases<T extends { guid: string; categoryGuid?: string }, C extends { guid: string }>(
  labiia: LabiiaAnalysisData | undefined, tags: T[], categories: C[]
): { tags: T[]; categories: C[] } {
  const cases = new Set(labiia?.cases.map((c) => c.codeGuid))
  const held = tags.filter((tg) => labiia?.codeTagMembers[tg.guid]?.some((g) => cases.has(g)))
  const used = new Set(held.map((tg) => tg.categoryGuid))
  return { tags: held, categories: categories.filter((c) => used.has(c.guid)) }
}

/** Cases chosen by a box that are no longer in the project. */
function goneCases(node: DNode, labiia: LabiiaAnalysisData | undefined): number {
  if ((node.caseMode ?? 'cases') !== 'cases') return 0
  const there = new Set(labiia?.cases.map((c) => c.codeGuid))
  return (node.caseGuids ?? []).filter((g) => !there.has(g)).length
}

/** The box's height below its header. `characteristics`: the height of the
 *  Characteristic box's controls, for a box that chooses by characteristic. */
export function caseBoxHeight(node: DNode, labiia: LabiiaAnalysisData | undefined, characteristics: number): number {
  const base = MODE_H + LINE_H + (goneCases(node, labiia) ? LINE_H : 0)
  if (!labiia?.cases.length) return base
  const mode = node.caseMode ?? 'cases'
  if (mode === 'cases') return base + SEARCH_H + LIST_H + 4
  if (mode === 'attribute') return base + characteristics
  return base
}

interface Props {
  node: DNode
  labiia: LabiiaAnalysisData | undefined
  /** How many cases the box chooses, and in how many documents they are heard. */
  reach: { cases: number; documents: number }
  /** Whether any case has a characteristic to choose by. */
  hasCharacteristics: boolean
  onChange: (patch: Partial<DNode>) => void
}

const field: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', fontSize: 9, padding: '2px 4px',
  border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)',
  background: 'var(--bg-primary)', color: 'var(--text-primary)'
}

const line: React.CSSProperties = {
  height: LINE_H, lineHeight: `${LINE_H}px`, fontSize: 9, color: 'var(--text-muted)',
  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
}

export function CaseBox({ node, labiia, reach, hasCharacteristics, onChange }: Props) {
  const { t } = useTranslation()
  const mode = node.caseMode ?? 'cases'
  const cases = labiia?.cases ?? []
  const gone = goneCases(node, labiia)
  const none = cases.length === 0
  const summary = none
    ? t('labiia.cases.filter.noCases')
    : mode === 'attribute' && !hasCharacteristics
      ? t('labiia.cases.filter.noCharacteristics')
      : `${t('labiia.cases.filter.count', { count: reach.cases })} · ${t('results.documentCount', { count: reach.documents })}`
  return (
    <div
      style={{ padding: '0 6px', pointerEvents: 'auto' }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <select
        aria-label={t('labiia.cases.filter.modeLabel')}
        value={mode}
        // A characteristic chosen in one way of choosing means nothing in another.
        onChange={(e) => onChange({ caseMode: e.target.value as CaseMode })}
        style={field}
      >
        <option value="cases">{t('labiia.cases.filter.mode.cases')}</option>
        <option value="participants">{t('labiia.cases.filter.mode.participants')}</option>
        <option value="moderators">{t('labiia.cases.filter.mode.moderators')}</option>
        <option value="attribute">{t('labiia.cases.filter.mode.attribute')}</option>
      </select>
      <div style={line} title={summary} role="status">{summary}</div>
      {gone > 0 && (
        <div style={{ ...line, color: 'var(--danger)' }} title={t('labiia.cases.filter.gone', { count: gone })} role="alert">
          {t('labiia.cases.filter.gone', { count: gone })}
        </div>
      )}
      {!none && mode === 'cases' && <CaseList cases={cases} chosen={node.caseGuids ?? []} onChange={(caseGuids) => onChange({ caseGuids })} />}
    </div>
  )
}

/** A list of the cases to tick. Only the rows in sight are drawn. */
function CaseList({ cases, chosen, onChange }: { cases: LabiiaAnalysisData['cases']; chosen: string[]; onChange: (guids: string[]) => void }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [top, setTop] = useState(0)
  const found = useMemo(() => {
    const key = nameKey(query)
    return key ? cases.filter((c) => [c.name, ...c.aliases].some((n) => nameKey(n).includes(key))) : cases
  }, [cases, query])
  const ticked = useMemo(() => new Set(chosen), [chosen])
  // A search can leave fewer rows than were scrolled past.
  const first = Math.max(0, Math.min(Math.floor(top / ROW_H), found.length - LIST_H / ROW_H) - SPARE)
  const rows = found.slice(first, first + LIST_H / ROW_H + SPARE * 2)
  return (
    <>
      <input
        type="search"
        value={query}
        placeholder={t('labiia.cases.filter.search')}
        aria-label={t('labiia.cases.filter.search')}
        onChange={(e) => { setQuery(e.target.value); setTop(0) }}
        style={{ ...field, height: SEARCH_H - 2 }}
      />
      <div
        // The canvas pans with the wheel; over the list, the wheel scrolls it.
        data-own-scroll
        role="group"
        aria-label={t('labiia.cases.title')}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
        style={{ height: LIST_H, overflowY: 'auto', marginTop: 2 }}
      >
        {found.length === 0 ? (
          <div style={line}>{t('labiia.cases.filter.notFound')}</div>
        ) : (
          <div style={{ height: found.length * ROW_H, position: 'relative' }}>
            {rows.map((c, i) => (
              <label
                key={c.codeGuid}
                title={c.name}
                style={{ position: 'absolute', top: (first + i) * ROW_H, left: 0, right: 0, height: ROW_H, display: 'flex', alignItems: 'center', gap: 4, fontSize: 9, cursor: 'pointer' }}
              >
                <input
                  type="checkbox"
                  checked={ticked.has(c.codeGuid)}
                  onChange={(e) => onChange(e.target.checked ? [...chosen, c.codeGuid] : chosen.filter((g) => g !== c.codeGuid))}
                  style={{ margin: 0, flexShrink: 0 }}
                />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
