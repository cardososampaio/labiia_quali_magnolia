/**
 * What each column of Codes in Documents says about the same code, to be read
 * side by side. The passages are those a click on the number lists, found by
 * the same query, so what is read is what was counted.
 *
 * Each passage says who speaks in it and where it is from. Where several
 * people of a column speak in one, it is under all their names and appears
 * once, as it counts once; what others say in it is told apart.
 */
import type { AnalysisInitData, QueryResult } from '../../models/types'
import type { CellScope } from '../../utils/narrow-query'
import { runQueryLive } from '../../stores/query-store'
import { tagMembershipFromTags } from '../../utils/survey-cell-scope'
import { queryForCell } from '../../utils/narrow-query'
import type { CaseScope } from '../cases/reach'
import { saidOf, saidParts, type SaidPart } from '../cases/said-parts'
import { tableContext } from '../tables/query-table-data'
import { rowsFromQueryResults, type SegmentRow } from '../tables/segment-rows'
import { reachOf } from '../units'

export interface ComparedColumn { id: string; label: string; sourceGuids: string[]; caseScope?: CaseScope }

/** A passage with the code it is read under and the column it is in. */
export interface ComparedPassage extends SegmentRow {
  codeGuid: string
  columnId: string
  /** The participants of the column who speak in it, or whoever moderates when no one else does. */
  who: { guid: string; name: string }[]
  /** The passage in pieces, by who says them; one piece when it is shown without its formatting. */
  parts: SaidPart[]
}

/** The passages one after the other from the same people and the same place. */
export interface PassageGroup { key: string; who: { guid: string; name: string }[]; sourceGuid: string; place: string; passages: ComparedPassage[] }

/** Every passage of the columns with the codes, code by code and column by column. */
export function comparedPassages(columns: ComparedColumn[], codeGuids: string[], scopeOf: (column: ComparedColumn) => CellScope | undefined, everything: AnalysisInitData): ComparedPassage[] {
  const context = tableContext()
  const surveys = new Set(context.sources.filter((s) => s.sourceType === 'survey').map((s) => s.guid))
  const membership = tagMembershipFromTags(context.tags)
  return codeGuids.flatMap((codeGuid) => columns.flatMap((column) => {
    const query = column.sourceGuids.length > 0
      ? queryForCell({ documentFilter: {}, codeCondition: { type: 'code', codeGuid } }, column.sourceGuids, scopeOf(column), membership, surveys)
      : null
    if (!query) return []
    const { results } = runQueryLive(query)
    return rowsFromQueryResults(results, context).map((row, i) => passageOf(row, results[i], codeGuid, column, everything))
  }))
}

function passageOf(row: SegmentRow, result: QueryResult, codeGuid: string, column: ComparedColumn, everything: AnalysisInitData): ComparedPassage {
  const limit = column.caseScope?.[row.sourceGuid]
  const heard = limit ? row.cases.filter((c) => limit.cases.includes(c.codeGuid)) : row.cases
  const participants = heard.filter((c) => c.role === 'participant')
  const who = (participants.length > 0 ? participants : heard).map((c) => ({ guid: c.codeGuid, name: c.name }))
  const said = result.said ?? (who.length > 0 && who.length < row.cases.length
    ? saidOf(result, reachOf(new Set(who.map((w) => w.guid)), row.sourceGuid, everything)) : undefined)
  return {
    ...row, codeGuid, columnId: column.id, who,
    // Without its formatting, a text no longer counts its characters as the document does.
    parts: row.raw ? [{ text: row.text, start: row.start, said: true }] : saidParts({ ...result, said })
  }
}

/** By who speaks and where, each in the order it first appears. */
export function groupedPassages(passages: ComparedPassage[]): PassageGroup[] {
  const groups = new Map<string, PassageGroup>()
  for (const p of passages) {
    const place = [p.sourceName, p.respondent?.label, p.question?.label].filter(Boolean).join(' · ')
    const key = [...p.who.map((w) => w.guid), '', p.sourceGuid, p.respondent?.id ?? '', p.question?.id ?? ''].join('\n')
    const group = groups.get(key)
    if (group) group.passages.push(p)
    else groups.set(key, { key, who: p.who, sourceGuid: p.sourceGuid, place, passages: [p] })
  }
  // The people of a column one after the other, each with all their documents.
  const first = new Map<string, number>()
  const person = (g: PassageGroup): string => g.who.map((w) => w.guid).join('\n')
  for (const g of groups.values()) if (!first.has(person(g))) first.set(person(g), first.size)
  return [...groups.values()].sort((a, b) => first.get(person(a))! - first.get(person(b))!)
}

/** Starts with what has something to read: up to three columns, or the first ones. */
export function firstToCompare(columns: { id: string; isSubtotal?: boolean }[], counts: number[]): string[] {
  const parts = columns.map((c, i) => ({ id: c.id, whole: !!c.isSubtotal, count: counts[i] ?? 0 })).filter((c) => !c.whole)
  const full = parts.filter((c) => c.count > 0)
  return (full.length >= 2 ? full : parts).slice(0, 3).map((c) => c.id)
}
