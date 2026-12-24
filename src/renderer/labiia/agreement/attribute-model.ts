/**
 * Agreement between coders on attributes: for each attribute of one value,
 * whether the coders gave the same value to the same document, respondent or
 * case. Each value is a nominal category: percentage and Cohen's kappa for
 * each pair, Krippendorff's alpha over everyone.
 *
 * An item left empty is missing data and takes no part in the figures;
 * "not stated" and "not applicable" are answers, and count as categories.
 */
import type { QDASet, SurveyFormatData, TagCategory, TagCategoryType } from '../../models/types'
import type { CoderProject, MatchedDoc } from '../../components/Analysis/intercoder/intercoder-model'
import type { AbsentState, AttributeMeta } from '../state/model'
import { createValueIndex } from '../attributes/attribute-grid-model'
import { subjectKey, valueKey, type SubjectRef } from '../attributes/subjects'

/** What a coder's project says about its items. A project loaded from a file
 *  and one made in memory give the same shape. */
export interface CoderAttributes {
  categories: TagCategory[]
  tags: QDASet[]
  meta: Record<string, AttributeMeta>
  cases: { guid: string; name: string }[]
}

export type ItemKind = 'document' | 'respondent' | 'case'

export interface ComparedItem {
  key: string
  kind: ItemKind
  name: string
}

export interface ItemValue {
  /** Two answers with the same key are the same answer. */
  key: string
  text: string
  absent?: AbsentState
}

/** A coder's answer: nothing where their project lacks the item, null where
 *  they have it and left it empty. */
export type Answer = ItemValue | null | undefined

export interface PairFigures {
  /** Items both gave a value to. */
  n: number
  agree: number
  percent: number | null
  kappa: number | null
}

export interface AttributeFigures {
  key: string
  name: string
  /** Items at least two coders gave a value to. */
  compared: number
  /** Items somebody filled and somebody who has them left empty. */
  incomplete: number
  pairs: PairFigures[]
  alpha: number | null
  divergences: { item: ComparedItem; answers: Answer[] }[]
}

export interface AttributeAgreement {
  /** The coders that have attributes, in order; `pairs` index into them. */
  coders: { id: string; label: string }[]
  pairs: [number, number][]
  attributes: AttributeFigures[]
  /** Attributes accepting several values, which aren't compared. */
  multiValued: string[]
  /** Coders whose project says nothing about attributes. */
  without: string[]
  /** A coder takes part in some documents only, so cases stay out. */
  casesLeftOut: boolean
}

// ── Figures ───────────────────────────────────────────────────────────

/** Cohen's kappa over any number of categories, from the two answers each
 *  item got. null when nothing was compared, or when chance agreement is
 *  total (both used one and the same value throughout). */
export function nominalPair(items: readonly (readonly [string, string])[]): PairFigures {
  const n = items.length
  if (n === 0) return { n, agree: 0, percent: null, kappa: null }
  let agree = 0
  const first = new Map<string, number>()
  const second = new Map<string, number>()
  for (const [a, b] of items) {
    if (a === b) agree++
    first.set(a, (first.get(a) ?? 0) + 1)
    second.set(b, (second.get(b) ?? 0) + 1)
  }
  let chance = 0
  for (const [value, count] of first) chance += count * (second.get(value) ?? 0)
  const po = agree / n
  const pe = chance / (n * n)
  return { n, agree, percent: po, kappa: pe >= 1 - 1e-12 ? null : (po - pe) / (1 - pe) }
}

/** Krippendorff's alpha, nominal, with any number of coders and missing
 *  answers: each unit is the values it got; a unit with fewer than two can't
 *  be paired. null when every pairable value is the same. */
export function nominalAlpha(units: readonly (readonly string[])[]): number | null {
  let n = 0
  let observed = 0
  const totals = new Map<string, number>()
  for (const unit of units) {
    const m = unit.length
    if (m < 2) continue
    n += m
    const counts = new Map<string, number>()
    for (const value of unit) counts.set(value, (counts.get(value) ?? 0) + 1)
    let same = 0
    for (const [value, count] of counts) {
      same += count * count
      totals.set(value, (totals.get(value) ?? 0) + count)
    }
    observed += (m * m - same) / (m - 1)
  }
  let same = 0
  for (const count of totals.values()) same += count * count
  const expected = n * n - same
  return expected > 0 ? 1 - ((n - 1) * observed) / expected : null
}

// ── Items ─────────────────────────────────────────────────────────────

const nameKey = (name: string): string => name.normalize('NFC').trim().toLocaleLowerCase()

/** An item with the reference it has in each project that has it. */
interface Matched extends ComparedItem { refs: (SubjectRef | undefined)[] }

/** Joins each project's list to the others': by id first, then by the other
 *  ways given, never two of one project into one item. */
function join<T>(
  lists: T[][],
  ways: ((x: T) => string | undefined)[],
  make: (x: T) => ComparedItem,
  ref: (x: T, project: number) => SubjectRef
): Matched[] {
  const out: Matched[] = []
  const known = ways.map(() => new Map<string, Matched[]>())
  lists.forEach((list, p) => {
    for (const x of list) {
      let found: Matched | undefined
      for (let w = 0; w < ways.length && !found; w++) {
        const by = ways[w](x)
        if (by) found = known[w].get(by)?.find((m) => !m.refs[p])
      }
      if (!found) {
        found = { ...make(x), refs: lists.map(() => undefined) }
        out.push(found)
      }
      found.refs[p] = ref(x, p)
      ways.forEach((way, w) => {
        const by = way(x)
        if (!by) return
        const at = known[w].get(by)
        if (!at) known[w].set(by, [found!])
        else if (!at.includes(found!)) at.push(found!)
      })
    }
  })
  return out
}

function documentItems(projects: CoderProject[], docs: readonly MatchedDoc[]): Matched[] {
  const out: Matched[] = []
  const sourcesOf = projects.map((p) => new Map(p.sources.map((s) => [s.guid, s])))
  for (const doc of docs) {
    const guids = projects.map((p) => doc.members[p.id])
    const sources = guids.map((g, p) => (g ? sourcesOf[p].get(g) : undefined))
    if (doc.sourceType !== 'survey') {
      out.push({
        key: `document ${doc.key}`, kind: 'document', name: doc.name,
        refs: sources.map((s) => (s ? { kind: 'document', sourceGuid: s.guid } : undefined))
      })
      continue
    }
    // A spreadsheet's rows. Ids match between copies of a project; a file
    // imported again is matched by its own identifier, then by name.
    const rows = join(
      sources.map((s) => (s?.formatData as SurveyFormatData | undefined)?.survey?.respondents ?? []),
      [(r) => r.id, (r) => r.rawRespondentId, (r) => nameKey(r.displayName)],
      (r) => ({ key: `respondent ${doc.key} ${r.id}`, kind: 'respondent', name: `${doc.name} · ${r.displayName}` }),
      (r, p) => ({ kind: 'respondent', sourceGuid: guids[p], id: r.id })
    )
    for (const row of rows) out.push(row)
  }
  return out
}

function caseItems(projects: CoderProject[]): Matched[] {
  return join(
    projects.map((p) => p.attributes!.cases),
    [(c) => c.guid, (c) => nameKey(c.name)],
    (c) => ({ key: `case ${c.guid}`, kind: 'case', name: c.name }),
    (c) => ({ kind: 'case', codeGuid: c.guid })
  )
}

// ── Attributes ────────────────────────────────────────────────────────

interface MatchedAttribute { name: string; key: string; type: TagCategoryType; members: (string | undefined)[] }

function matchAttributes(projects: CoderProject[]): MatchedAttribute[] {
  const out: MatchedAttribute[] = []
  projects.forEach((p, i) => {
    for (const c of p.attributes!.categories) {
      const found = out.find((a) => !a.members[i] && a.key === c.guid)
        ?? out.find((a) => !a.members[i] && nameKey(a.name) === nameKey(c.name))
      if (found) found.members[i] = c.guid
      else {
        const members: (string | undefined)[] = projects.map(() => undefined)
        members[i] = c.guid
        out.push({ name: c.name, key: c.guid, type: c.type, members })
      }
    }
  })
  return out
}

/** Projects of other versions don't say how many values an attribute takes:
 *  it takes one when nothing in the project has more than one. */
function singleValued(meta: AttributeMeta | undefined, values: ReadonlyMap<string, readonly string[]> | undefined): boolean {
  if (meta?.cardinality) return meta.cardinality === 'one'
  return meta?.display === 'boolean' || [...(values?.values() ?? [])].every((v) => v.length <= 1)
}

function comparedKey(value: string, type: TagCategoryType): string {
  // "3.50" and "3.5" are one number.
  if (type === 'numeric' && value.trim() !== '' && Number.isFinite(Number(value))) return String(Number(value))
  return valueKey(value)
}

/**
 * Compares the attributes of the projects that have them, over `docs` (and
 * the rows of the spreadsheets among them) and over every case.
 */
export function compareAttributes(all: CoderProject[], docs: readonly MatchedDoc[]): AttributeAgreement {
  const projects = all.filter((p) => p.attributes)
  const limited = all.filter((p) => p.documents)
  const scoped = docs.filter((d) => limited.every((p) => p.documents!.includes(d.members[p.id])))
  const casesLeftOut = limited.length > 0
  const pairs: [number, number][] = []
  for (let i = 0; i < projects.length; i++) for (let j = i + 1; j < projects.length; j++) pairs.push([i, j])
  const result: AttributeAgreement = {
    coders: projects.map((p) => ({ id: p.id, label: p.label })),
    pairs,
    attributes: [],
    multiValued: [],
    without: all.filter((p) => !p.attributes).map((p) => p.label),
    casesLeftOut
  }
  if (projects.length < 2) return result

  const items = [...documentItems(projects, scoped), ...(casesLeftOut ? [] : caseItems(projects))]
  const indexes = projects.map((p) => createValueIndex()(p.attributes!.tags))

  for (const attribute of matchAttributes(projects)) {
    const metas = attribute.members.map((guid, p) => (guid ? projects[p].attributes!.meta[guid] : undefined))
    if (!attribute.members.every((guid, p) => !guid || singleValued(metas[p], indexes[p].get(guid)?.values))) {
      result.multiValued.push(attribute.name)
      continue
    }
    const units: string[][] = []
    const perPair: [string, string][][] = pairs.map(() => [])
    const divergences: AttributeFigures['divergences'] = []
    let compared = 0
    let incomplete = 0
    for (const item of items) {
      const answers = item.refs.map((ref, p): Answer => {
        if (!ref) return undefined
        const guid = attribute.members[p]
        if (!guid) return null
        const subject = subjectKey(ref)
        const values = indexes[p].get(guid)?.values.get(subject)
        if (values?.length) {
          const keys = [...new Set(values.map((v) => comparedKey(v, attribute.type)))].sort()
          return { key: keys.join('\u0001'), text: values.join('; ') }
        }
        const absent = metas[p]?.absent?.[subject]
        return absent ? { key: `\u0000${absent}`, text: '', absent } : null
      })
      const given = answers.flatMap((a) => (a ? [a.key] : []))
      if (given.length === 0) continue
      const empty = answers.includes(null)
      if (empty) incomplete++
      if (given.length >= 2) { compared++; units.push(given) }
      pairs.forEach(([i, j], k) => {
        const a = answers[i]
        const b = answers[j]
        if (a && b) perPair[k].push([a.key, b.key])
      })
      const holders = answers.filter((a) => a !== undefined).length
      if (holders >= 2 && (empty || new Set(given).size > 1)) divergences.push({ item, answers })
    }
    if (compared === 0 && divergences.length === 0) continue
    result.attributes.push({
      key: attribute.key, name: attribute.name, compared, incomplete,
      pairs: perPair.map(nominalPair), alpha: nominalAlpha(units), divergences
    })
  }
  return result
}

/** Alpha is shown for three or more coders, and for two when some answers are missing. */
export function alphaShown(a: AttributeAgreement): boolean {
  return a.coders.length >= 3 || a.attributes.some((x) => x.incomplete > 0)
}
