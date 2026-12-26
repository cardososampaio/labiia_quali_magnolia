/**
 * The stops of the guided tour, in the order of a piece of research: gather
 * the material, code it, analyse it, conclude. Each stop lights real parts of
 * the window; their texts are `labiia.tour.stop.<id>` in the catalogues.
 */
import type { RibbonFamily } from '../../components/Toolbar/Ribbon'
import type { Placement } from './geometry'

export type StopId =
  | 'window' | 'project' | 'sources' | 'documents'
  | 'coding' | 'codes' | 'notes'
  | 'query' | 'analyses' | 'lexical' | 'ai'
  | 'team' | 'view' | 'help'
export type ChapterId = 'gather' | 'code' | 'analyse' | 'conclude'

export interface Stop {
  id: StopId
  chapter: ChapterId
  /** Its colour: the one the same actions have in the ribbon. */
  family: RibbonFamily
  /** The ribbon tab it needs open. */
  tab?: string
  /** The panel it needs on the screen. */
  panel?: 'documents' | 'codes'
  /** What to light: one opening per entry, around everything its selector finds. The card goes beside the first. */
  lights: string[]
  placement: Placement
  /** What the stop holds, group by group, as `labiia.tour.<id>.<point>`: a name and a sentence. The picture takes more room, too. */
  points?: string[]
  /** Keyboard shortcuts told in the card, as `labiia.tour.keys.<id>`. */
  keys?: { id: string; combo: string }[]
}

const buttons = (...ids: string[]): string => ids.map((id) => `.ribbon-btn[data-ribbon-id="${id}"]`).join(', ')
const panel = (id: 'documents' | 'codes'): string => `[data-panel-id="${id}"] .panel`
const TAB = '.ribbon-tab[aria-selected="true"]'

export const STOPS: readonly Stop[] = [
  { id: 'window', chapter: 'gather', family: 'sources', tab: 'home', panel: 'documents', lights: ['[data-tour="viewer"]', '.ribbon-tab, .ribbon-btn', `${panel('documents')}, ${panel('codes')}`], placement: 'inside', keys: [{ id: 'ribbon', combo: 'Ctrl+F1' }] },
  { id: 'project', chapter: 'gather', family: 'sources', tab: 'home', lights: ['.start-button', '.status-bar'], placement: 'bottom', keys: [{ id: 'save', combo: 'Ctrl+S' }, { id: 'start', combo: 'Alt+Home' }] },
  { id: 'sources', chapter: 'gather', family: 'sources', tab: 'home', lights: [buttons('import', 'zotero', 'folder'), TAB], placement: 'bottom' },
  { id: 'documents', chapter: 'gather', family: 'sources', tab: 'home', panel: 'documents', lights: [panel('documents')], placement: 'right' },
  { id: 'coding', chapter: 'code', family: 'coding', tab: 'home', lights: ['[data-tour="viewer"]'], placement: 'inside' },
  { id: 'codes', chapter: 'code', family: 'coding', tab: 'home', panel: 'codes', lights: [panel('codes')], placement: 'right' },
  { id: 'notes', chapter: 'code', family: 'coding', tab: 'home', lights: [buttons('codebook', 'tags', 'attribute-grid', 'records', 'logbook', 'memos'), TAB], placement: 'bottom' },
  { id: 'query', chapter: 'analyse', family: 'query', tab: 'home', lights: [buttons('query'), TAB], placement: 'bottom' },
  { id: 'analyses', chapter: 'analyse', family: 'analysis', tab: 'analyses', lights: [buttons('codes-in-documents', 'framework-matrix', 'code-cooccurrences', 'code-orders', 'code-frequencies', 'code-patterns', 'coding-clusters', 'new-codes', 'results-in-documents', 'word-frequencies', 'word-combinations', 'relationship-map'), TAB], placement: 'bottom' },
  { id: 'lexical', chapter: 'analyse', family: 'lexical', tab: 'lexical', lights: ['.ribbon-group', TAB], placement: 'bottom', points: ['exploration', 'structure', 'keywords'] },
  { id: 'ai', chapter: 'analyse', family: 'query', tab: 'ai', lights: ['.ribbon-group', TAB], placement: 'bottom' },
  { id: 'team', chapter: 'conclude', family: 'reports', tab: 'analyses', lights: [buttons('intercoder-agreement', 'reports', 'transparency', 'code-history'), TAB], placement: 'bottom' },
  { id: 'view', chapter: 'conclude', family: 'structure', tab: 'view', lights: ['.ribbon-group', TAB], placement: 'bottom' },
  { id: 'help', chapter: 'conclude', family: 'sources', tab: 'help', lights: [buttons('tutorial', 'manual'), TAB], placement: 'bottom' }
]

export const CHAPTERS: readonly { id: ChapterId; family: RibbonFamily }[] = [
  { id: 'gather', family: 'sources' },
  { id: 'code', family: 'coding' },
  { id: 'analyse', family: 'analysis' },
  { id: 'conclude', family: 'reports' }
]
