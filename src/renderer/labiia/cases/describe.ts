/**
 * Whose speech a document filter keeps, in words: for the names of queries,
 * the Document Selector's boxes and the documents read only in part.
 */
import type { DConn, DNode } from '../../utils/document-graph'
import { currentLanguage, t } from '../../i18n'
import type { LabiiaAnalysisData } from '../system-codes/analysis-data'
import { speakersByDocument, type CaseLimit, type CaseScope } from './scope'

export type CaseNames = Pick<LabiiaAnalysisData, 'cases' | 'caseSelections'>
type Tag = { guid: string; name: string; categoryGuid?: string; value?: string }
type Category = { guid: string; name: string }

export interface CaseWordsData {
  labiia: CaseNames | undefined
  tags: readonly Tag[]
  categories: readonly Category[]
}

const SHOWN = 3

/** "Ana", "Ana e Bia", "Ana, Bia, Carla e mais 4". */
export function listNames(names: readonly string[], shown = SHOWN): string {
  // One name too many is written out: "and 1 more" is longer than most names.
  const items = names.length > shown + 1 ? [...names.slice(0, shown), t('labiia.cases.filter.more', { count: names.length - shown })] : [...names]
  return new Intl.ListFormat(currentLanguage(), { style: 'long', type: 'conjunction' }).format(items)
}

/** The names of some cases, in the project's order. Cases that are gone have none. */
export function caseNames(labiia: Pick<CaseNames, 'cases'> | undefined, guids: Iterable<string>): string[] {
  const wanted = new Set(guids)
  return (labiia?.cases ?? []).filter((c) => wanted.has(c.codeGuid)).map((c) => c.name)
}

/** "só a fala de Ana e Bia" under a document read only in part, short and in full. */
export function partialDocumentNote(sourceGuid: string, limit: CaseLimit, labiia: CaseNames | undefined): { short: string; full: string } | null {
  const kept = new Set(limit.cases)
  const heard = [...speakersByDocument(labiia).get(sourceGuid)?.cases ?? []]
  const names = caseNames(labiia, limit.rest ? heard.filter((c) => !kept.has(c)) : limit.cases)
  if (names.length === 0) return null
  const key = limit.rest ? 'labiia.cases.filter.without' : 'labiia.cases.filter.only'
  return { short: t(key, { names: listNames(names) }), full: t(key, { names: listNames(names, names.length) }) }
}

/** What a box that chooses by characteristic asks, as "Gênero = F"; null while nothing is chosen. */
export function criterionOf(node: DNode, tags: readonly Tag[], categories: readonly Category[]): string | null {
  const tag = (guid?: string): Tag | undefined => (guid ? tags.find((x) => x.guid === guid) : undefined)
  const text = (x: Tag | undefined): string => x?.value || x?.name || ''
  const name = categories.find((c) => c.guid === node.tagCategoryGuid)?.name
  if (node.betweenMode === 'between' || node.betweenMode === 'not-between') {
    const from = node.rangeFrom ?? text(tag(node.tagGuid))
    const to = node.rangeTo ?? text(tag(node.tagGuid2))
    // With one end of a range of numbers missing, the box chooses as "is".
    const open = node.rangeFrom !== undefined || node.rangeTo !== undefined
    if (name && (from.trim() || to.trim()) && (open || (from && to))) {
      return t(node.betweenMode === 'between' ? 'labiia.cases.filter.criterion.between' : 'labiia.cases.filter.criterion.notBetween',
        { name, from: from.trim() || '…', to: to.trim() || '…' })
    }
  }
  const chosen = tag(node.tagGuid)
  if (!chosen) return null
  return name ? t('labiia.cases.filter.criterion.is', { name, value: text(chosen) }) : text(chosen)
}

type Phrase = 'in' | 'without'

function boxPhrase(node: DNode, way: Phrase, data: CaseWordsData): string | null {
  switch (node.caseMode ?? 'cases') {
    case 'participants': return t(`labiia.cases.filter.describe.${way}Participants`)
    case 'moderators': return t(`labiia.cases.filter.describe.${way}Moderators`)
    case 'attribute': {
      const criterion = criterionOf(node, data.tags, data.categories)
      return criterion ? t(`labiia.cases.filter.describe.${way}Criterion`, { criterion }) : null
    }
    default: {
      const names = caseNames(data.labiia, node.caseGuids ?? [])
      return names.length ? t(`labiia.cases.filter.describe.${way}Names`, { names: listNames(names) }) : null
    }
  }
}

/** The Case boxes that reach Result, each with whether it takes speech away. */
export function wiredCaseBoxes(graph: { nodes: DNode[]; conns: DConn[] } | undefined): { node: DNode; taken: boolean }[] {
  const out: { node: DNode; taken: boolean }[] = []
  if (!graph?.nodes.some((n) => n.kind === 'case')) return out
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const result = graph.nodes.find((n) => n.kind === 'result')
  const last = result && graph.conns.find((c) => c.to === result.id)
  const visited = new Set<string>()
  const walk = (id: string, taken: boolean): void => {
    const node = visited.has(id) ? undefined : nodes.get(id)
    visited.add(id)
    if (!node) return
    if (node.kind === 'case') out.push({ node, taken })
    if (node.kind !== 'setOp') return
    const inputs = graph.conns.filter((c) => c.to === id).sort((a, b) => a.toPort - b.toPort)
    inputs.forEach((c, i) => walk(c.from, i > 0 && node.setOps?.[i - 1] === 'subtract' ? !taken : taken))
  }
  if (last) walk(last.from, false)
  return out
}

/** A scope with no graph (made by clicking a number): from the parts themselves. */
function scopePhrases(scope: CaseScope, labiia: CaseNames | undefined): string[] {
  const heard = speakersByDocument(labiia)
  const kept = new Set<string>()
  const taken = new Set<string>()
  const present = new Set<string>()
  for (const [guid, limit] of Object.entries(scope)) {
    const speakers = heard.get(guid)?.cases ?? new Set<string>()
    for (const c of speakers) present.add(c)
    if (!limit.rest) { for (const c of limit.cases) kept.add(c); continue }
    const inIt = new Set(limit.cases)
    for (const c of speakers) if (!inIt.has(c)) taken.add(c)
  }
  const phrase = (guids: Set<string>, way: Phrase): string[] => {
    const names = caseNames(labiia, guids)
    if (names.length === 0) return []
    // Everyone of one part who is heard there is said by the part, not one by one.
    for (const [role, key] of [['participant', 'Participants'], ['moderator', 'Moderators']] as const) {
      const all = (labiia?.cases ?? []).filter((c) => c.role === role && present.has(c.codeGuid))
      if (names.length > 1 && all.length === names.length && all.every((c) => guids.has(c.codeGuid))) {
        return [t(`labiia.cases.filter.describe.${way}${key}`)]
      }
    }
    return [t(`labiia.cases.filter.describe.${way}Names`, { names: listNames(names) })]
  }
  return [...phrase(kept, 'in'), ...phrase(taken, 'without')]
}

/** "nas falas de Ana", "sem as falas da moderação"; empty when the filter keeps everyone's. */
export function describeCaseFilter(
  filter: { graph?: { nodes: DNode[]; conns: DConn[] }; caseScope?: CaseScope },
  data: CaseWordsData
): string {
  // A graph says it all: a scope kept beside one is not read.
  const phrases = filter.graph?.nodes.length
    ? wiredCaseBoxes(filter.graph).flatMap(({ node, taken }) => boxPhrase(node, taken ? 'without' : 'in', data) ?? [])
    : filter.caseScope ? scopePhrases(filter.caseScope, data.labiia) : []
  return [...new Set(phrases)].join(', ')
}

/** A Case box's short name, on the canvas and in its menus. */
export function caseBoxName(node: DNode, data: CaseWordsData): string {
  switch (node.caseMode ?? 'cases') {
    case 'participants': return t('labiia.cases.filter.mode.participants')
    case 'moderators': return t('labiia.cases.filter.mode.moderators')
    case 'attribute': return criterionOf(node, data.tags, data.categories) ?? t('labiia.cases.filter.box')
    default: {
      const names = caseNames(data.labiia, node.caseGuids ?? [])
      return names.length ? listNames(names, 1) : t('labiia.cases.filter.box')
    }
  }
}
