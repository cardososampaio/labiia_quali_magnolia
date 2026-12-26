/**
 * How many people, instead of how many passages: of the cases that speak
 * where a column of Codes in Documents reads, how many say something coded
 * with a code.
 *
 * People are told apart by their guid, never by name. Someone in two columns
 * is in both and counts once in the total. Who can be counted is always said
 * beside the count: participants with something to say there. Whoever
 * moderates is not one of them, and where nobody speaks there is no count at
 * all, which is not the same as zero.
 */
import type { AnalysisInitData, PlainTextSelection } from '../../models/types'
import type { AnalysisColumn } from '../../components/Analysis/survey-grouping'
import type { GroupByEntry } from '../../components/Analysis/group-by'
import { subjectKey } from '../attributes/subjects'
import { casesHeard, speakersByDocument } from './scope'
import { Reach, cellKeyOf } from './reach'

/** The people of a cell: those with the code, with how many passages, and all who could have it. */
export interface CasesCell { people: { caseGuid: string; passages: number }[]; eligible: string[] }

type Column = Pick<AnalysisColumn, 'id' | 'sourceGuids' | 'isSubtotal' | 'caseScope'>
/** Person → the passages that count for them. */
type Heard = Map<string, Set<string>>

interface Tally { eligible: Set<string>; byCode: Map<string, Heard> }

/** Each participant's coded passages in a document, as it is whole. */
function saidIn(data: AnalysisInitData, sourceGuid: string): Map<string, PlainTextSelection[]> {
  const speakers = speakersByDocument(data.labiia).get(sourceGuid)
  const out = new Map<string, PlainTextSelection[]>()
  if (!speakers) return out
  const roles = new Map(data.labiia!.cases.map((c) => [c.codeGuid, c.role]))
  // Under a filter by case the passages were moved to the text that is left.
  const cut = data.caseCuts?.[sourceGuid]
  const spoken = cut?.spoken ?? data.labiia!.caseSelections[sourceGuid] ?? []
  const coded = cut?.selections ?? data.sourceSelections[sourceGuid] ?? []
  const owners = speakers.owners.length > 0 ? { owners: [...speakers.owners] } : {}
  for (const c of casesHeard(data, sourceGuid)) {
    if (roles.get(c) !== 'participant') continue
    const reach = Reach.of(spoken, { cases: [c], ...owners })
    out.set(c, coded.filter((s) => reach.has(s)))
  }
  return out
}

const nothing = (): Tally => ({ eligible: new Set(), byCode: new Map() })

function add(into: Tally, code: string, caseGuid: string, passage: string): void {
  let people = into.byCode.get(code)
  if (!people) into.byCode.set(code, (people = new Map()))
  const passages = people.get(caseGuid)
  if (passages) passages.add(passage)
  else people.set(caseGuid, new Set([passage]))
}

/** `scoped`: the data the column counts in, which for a spreadsheet says which answers are its. */
function tallyOf(data: AnalysisInitData, column: Column, scoped: AnalysisInitData, said: (g: string) => Map<string, PlainTextSelection[]>): Tally {
  const tally = nothing()
  for (const g of column.sourceGuids) {
    const limit = column.caseScope?.[g] && new Set(column.caseScope[g].cases)
    const answers = (column.caseScope ? data : scoped).surveyCodableCells?.[g]
    const cells = answers && new Set(answers.map(cellKeyOf))
    const inColumn = (s: PlainTextSelection): boolean => !cells || !s.surveyCell || cells.has(cellKeyOf(s.surveyCell))
    const owners = speakersByDocument(data.labiia).get(g)?.owners ?? []
    for (const [caseGuid, passages] of said(g)) {
      if (limit && !limit.has(caseGuid)) continue
      const speaks = !cells || owners.includes(caseGuid)
        || (data.caseCuts?.[g]?.spoken ?? data.labiia?.caseSelections[g] ?? []).some((s) => inColumn(s) && s.codings.some((c) => c.codeGuid === caseGuid))
      if (!speaks) continue
      tally.eligible.add(caseGuid)
      for (const s of passages) if (inColumn(s)) for (const c of s.codings) add(tally, c.codeGuid, caseGuid, `${g}:${s.guid}`)
    }
  }
  return tally
}

function together(tallies: Tally[]): Tally {
  const all = nothing()
  for (const t of tallies) {
    for (const c of t.eligible) all.eligible.add(c)
    for (const [code, people] of t.byCode) for (const [c, passages] of people) for (const p of passages) add(all, code, c, p)
  }
  return all
}

function cellOf(tally: Tally, codeGuids: readonly string[], order: readonly string[]): CasesCell {
  const passages: Heard = new Map()
  for (const code of codeGuids) {
    for (const [c, own] of tally.byCode.get(code) ?? []) {
      const all = passages.get(c) ?? new Set<string>()
      for (const p of own) all.add(p)
      passages.set(c, all)
    }
  }
  return {
    people: order.flatMap((c) => { const own = passages.get(c); return own ? [{ caseGuid: c, passages: own.size }] : [] }),
    eligible: order.filter((c) => tally.eligible.has(c))
  }
}

export interface CasesGrid {
  cells: CasesCell[][]
  /** A code in any of the columns. */
  rowTotals: CasesCell[]
  /** Any of the codes in a column. */
  columnTotals: CasesCell[]
  total: CasesCell
}

export function countCases(data: AnalysisInitData, columns: Column[], columnData: Map<string, AnalysisInitData>, codeGuids: string[]): CasesGrid {
  const known = new Map<string, Map<string, PlainTextSelection[]>>()
  const said = (g: string): Map<string, PlainTextSelection[]> => {
    let own = known.get(g)
    if (!own) known.set(g, (own = saidIn(data, g)))
    return own
  }
  const order = (data.labiia?.cases ?? []).map((c) => c.codeGuid)
  const tallies = columns.map((c) => tallyOf(data, c, columnData.get(c.id) ?? data, said))
  const all = together(tallies.filter((_, j) => !columns[j].isSubtotal))
  return {
    cells: codeGuids.map((code) => tallies.map((t) => cellOf(t, [code], order))),
    rowTotals: codeGuids.map((code) => cellOf(all, [code], order)),
    columnTotals: tallies.map((t) => cellOf(t, codeGuids, order)),
    total: cellOf(all, codeGuids, order)
  }
}

/** The participants a characteristic's columns leave out, by why they have no value. */
export interface WithoutValue { categoryGuid: string; name: string; missing: string[]; notApplicable: string[] }

export function withoutValue(data: AnalysisInitData, groupBy: readonly GroupByEntry[], sourceGuids: string[]): WithoutValue[] {
  const roles = new Map((data.labiia?.cases ?? []).map((c) => [c.codeGuid, c.role]))
  const heard = new Set(sourceGuids.flatMap((g) => casesHeard(data, g)).filter((c) => roles.get(c) === 'participant'))
  return groupBy.flatMap((entry) => {
    if (entry.kind !== 'caseCategory') return []
    const category = data.categories.find((c) => c.guid === entry.categoryGuid)
    if (!category) return []
    const have = new Set(data.tags.filter((x) => x.categoryGuid === category.guid).flatMap((x) => data.labiia?.codeTagMembers[x.guid] ?? []))
    const absent = data.labiia?.attributeMeta[category.guid]?.absent ?? {}
    const none = [...heard].filter((c) => !have.has(c))
    const notApplicable = none.filter((codeGuid) => absent[subjectKey({ kind: 'case', codeGuid })] === 'notApplicable')
    const missing = none.filter((c) => !notApplicable.includes(c))
    return none.length > 0 ? [{ categoryGuid: category.guid, name: category.name, missing, notApplicable }] : []
  })
}
