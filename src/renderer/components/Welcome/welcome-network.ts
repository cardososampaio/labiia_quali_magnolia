/**
 * The welcome screen's word network: its words, its edges and where each
 * one goes in a panel of any size. The words are the program's own terms, in
 * the four communities of its colours (sources, coding, lexical, queries),
 * around the central word. Positions are worked out from the panel's size,
 * instead of stretching a drawing, so the network fills a notebook's screen
 * and an ultrawide monitor alike, with words that stay readable.
 */
export type Family = 'sources' | 'coding' | 'query' | 'lexical' | 'affect'
export type CommunityId = 'code' | 'text' | 'word' | 'theme'
export type WordId =
  | 'analysis'
  | CommunityId
  | 'category' | 'memo' | 'interview' | 'source' | 'corpus' | 'frequency' | 'speech' | 'meaning'

interface LeafSpec {
  id: WordId
  /** From its community's central word, before scaling. */
  dx: number
  dy: number
  r: number
  family?: Family
}
interface CommunitySpec {
  id: CommunityId
  family: Family
  /** Which corner it goes to, a little off the exact symmetry of a grid. */
  side: [x: number, y: number]
  leaves: [LeafSpec, LeafSpec]
}

export const COMMUNITIES: CommunitySpec[] = [
  {
    id: 'code', family: 'coding', side: [-0.97, -1.04],
    leaves: [{ id: 'category', dx: -132, dy: -58, r: 11 }, { id: 'memo', dx: 6, dy: -124, r: 8 }]
  },
  {
    id: 'text', family: 'sources', side: [1.03, -0.94],
    leaves: [{ id: 'interview', dx: -22, dy: -122, r: 10 }, { id: 'source', dx: 128, dy: -64, r: 8 }]
  },
  {
    id: 'word', family: 'lexical', side: [-1.03, 0.9],
    leaves: [{ id: 'corpus', dx: -126, dy: 66, r: 11 }, { id: 'frequency', dx: 22, dy: 118, r: 8 }]
  },
  {
    id: 'theme', family: 'query', side: [0.97, 1],
    leaves: [{ id: 'speech', dx: -30, dy: 116, r: 8 }, { id: 'meaning', dx: 122, dy: 58, r: 11, family: 'affect' }]
  }
]

/** Joined by a dashed line: communities whose words meet in the same texts. */
export const BRIDGES: [CommunityId, CommunityId][] = [['code', 'text'], ['word', 'theme']]

const HUB_RADIUS = 21
const CORE_RADIUS = 32

export interface Place {
  x: number
  y: number
  r: number
}
export interface NetworkLayout {
  /** How much bigger or smaller than the drawing's own size. */
  scale: number
  places: Record<WordId, Place>
  font: { core: number; hub: number; leaf: number }
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))

export function layoutNetwork(width: number, height: number): NetworkLayout {
  const scale = clamp(Math.min(width / 830, height / 700), 0.55, 2.6)
  const cx = width / 2
  // A little under the middle: the window's buttons are at the top.
  const cy = height / 2 + 4 * scale
  // Wider panels open the network sideways, up to the point where the
  // communities would look adrift from the centre.
  const spreadX = Math.min(width * 0.262, 300 * scale)
  const spreadY = height * 0.205
  const places = { analysis: { x: cx, y: cy, r: CORE_RADIUS * scale } } as Record<WordId, Place>
  for (const c of COMMUNITIES) {
    const hub = { x: cx + c.side[0] * spreadX, y: cy + c.side[1] * spreadY, r: HUB_RADIUS * scale }
    places[c.id] = hub
    for (const l of c.leaves) places[l.id] = { x: hub.x + l.dx * scale, y: hub.y + l.dy * scale, r: l.r * scale }
  }
  return {
    scale,
    places,
    font: { core: Math.max(15, 19 * scale), hub: Math.max(13.5, 16 * scale), leaf: Math.max(12, 13 * scale) }
  }
}

export const communityOf = (id: WordId): CommunitySpec | undefined =>
  COMMUNITIES.find((c) => c.id === id || c.leaves.some((l) => l.id === id))

export const edgeKey = (a: WordId, b: WordId): string => `${a}-${b}`

/**
 * What stays lit while the pointer is on a word: its community and whatever
 * it is joined to. The central word is joined to the four communities'
 * central words, so it lights those and not the words around them.
 */
export function litBy(id: WordId): { words: Set<WordId>; edges: Set<string> } {
  const words = new Set<WordId>([id])
  const edges = new Set<string>()
  const own = communityOf(id)
  if (!own) {
    for (const c of COMMUNITIES) {
      words.add(c.id)
      edges.add(edgeKey('analysis', c.id))
    }
    return { words, edges }
  }
  words.add(own.id)
  for (const l of own.leaves) {
    words.add(l.id)
    edges.add(edgeKey(own.id, l.id))
  }
  if (id === own.id) {
    words.add('analysis')
    edges.add(edgeKey('analysis', id))
    for (const [a, b] of BRIDGES) {
      if (a !== id && b !== id) continue
      words.add(a).add(b)
      edges.add(edgeKey(a, b))
    }
  }
  return { words, edges }
}
