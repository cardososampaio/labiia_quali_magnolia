/**
 * The tour's word network, in the manner of the welcome screen's: its words
 * are the stops, its communities the four moments of the research. The
 * opening ends on it, and the closing screen uses it as the way back to any
 * stop. Seen stops are full; the others wait as open circles.
 */
import { useTranslation } from 'react-i18next'
import { STOPS, CHAPTERS, type ChapterId, type StopId } from './stops'

export const NETWORK_SIZE = 560
const CORE = { x: 280, y: 286, r: 25 }

const PLACES: Record<StopId, [x: number, y: number, r: number]> = {
  window: [72, 122, 10], project: [150, 62, 11], sources: [172, 168, 18], documents: [84, 214, 12],
  coding: [398, 160, 18], codes: [476, 88, 12], notes: [492, 204, 11],
  query: [506, 350, 11], analyses: [404, 402, 18], lexical: [492, 462, 13], ai: [382, 500, 12],
  team: [166, 408, 17], view: [72, 440, 10], help: [168, 506, 11]
}
/** The first of each community: joined to the centre and to its companions. */
const HUBS: Record<ChapterId, StopId> = { gather: 'sources', code: 'coding', analyse: 'analyses', conclude: 'team' }
/** Edges between communities, dashed as in the Similitude figures. */
const BRIDGES: [StopId, StopId][] = [['project', 'codes'], ['notes', 'query'], ['ai', 'help'], ['view', 'documents']]

/** Where the three phrases of the opening land: the hubs of their colours. */
export const LANDING: StopId[] = ['sources', 'coding', 'analyses']

const curve = (ax: number, ay: number, bx: number, by: number, bend = 0.12): string =>
  `M${ax},${ay}Q${(ax + bx) / 2 - (by - ay) * bend},${(ay + by) / 2 + (bx - ax) * bend} ${bx},${by}`

function halo(chapter: ChapterId): { cx: number; cy: number; r: number } {
  const members = STOPS.filter((s) => s.chapter === chapter).map((s) => PLACES[s.id])
  const cx = members.reduce((n, [x]) => n + x, 0) / members.length
  const cy = members.reduce((n, [, y]) => n + y, 0) / members.length + 6
  return { cx, cy, r: Math.max(...members.map(([x, y, r]) => Math.hypot(x - cx, y - cy) + r)) + 20 }
}

interface Props {
  /** Milliseconds before it starts to be drawn. */
  delay?: number
  seen?: readonly StopId[]
  onPick?: (id: StopId) => void
}

export function TourNetwork({ delay = 0, seen, onPick }: Props) {
  const { t } = useTranslation()
  const at = (ms: number): React.CSSProperties => ({ animationDelay: `${delay + ms}ms` })
  return (
    <svg className="tour-network" viewBox={`0 0 ${NETWORK_SIZE} ${NETWORK_SIZE}`} role={onPick ? 'group' : 'img'} aria-label={t('labiia.tour.map')}>
      {CHAPTERS.map((c, i) => {
        const h = halo(c.id)
        return <circle key={c.id} data-family={c.family} className="tour-net-halo" cx={h.cx} cy={h.cy} r={h.r} style={at(520 + i * 120)} />
      })}
      <g fill="none" strokeLinecap="round">
        {BRIDGES.map(([a, b], i) => <path key={a} className="tour-net-bridge" d={curve(PLACES[a][0], PLACES[a][1], PLACES[b][0], PLACES[b][1], 0.16)} style={at(1100 + i * 90)} />)}
        {CHAPTERS.map((c, i) => {
          const [x, y] = PLACES[HUBS[c.id]]
          return <path key={c.id} data-family={c.family} className="tour-net-edge" strokeWidth={3.4} pathLength={1} d={curve(CORE.x, CORE.y, x, y)} style={at(260 + i * 90)} />
        })}
        {STOPS.filter((s) => HUBS[s.chapter] !== s.id).map((s, i) => {
          const [x, y] = PLACES[HUBS[s.chapter]]
          const family = CHAPTERS.find((c) => c.id === s.chapter)!.family
          return <path key={s.id} data-family={family} className="tour-net-edge" strokeWidth={1.9} pathLength={1} d={curve(x, y, PLACES[s.id][0], PLACES[s.id][1])} style={at(620 + i * 50)} />
        })}
      </g>
      <g data-family="neutral" className="tour-net-stop is-seen">
        <g className="tour-net-pop" style={at(120)}>
          <circle className="tour-net-ring" cx={CORE.x} cy={CORE.y} r={CORE.r + 7} />
          <circle className="tour-net-node" cx={CORE.x} cy={CORE.y} r={CORE.r} />
          <circle className="tour-net-shine" cx={CORE.x - 8} cy={CORE.y - 9} r={7} />
        </g>
        <text className="tour-net-label is-main" x={CORE.x} y={CORE.y + CORE.r + 24} style={at(400)}>{t('labiia.tour.core')}</text>
      </g>
      {STOPS.map((s, i) => {
        const [x, y, r] = PLACES[s.id]
        const main = HUBS[s.chapter] === s.id
        const family = main ? CHAPTERS.find((c) => c.id === s.chapter)!.family : s.family
        const name = t(`labiia.tour.stop.${s.id}.short`)
        const wasSeen = !seen || seen.includes(s.id)
        return (
          <g
            key={s.id}
            data-family={family}
            data-stop={s.id}
            className={`tour-net-stop${wasSeen ? ' is-seen' : ''}${onPick ? ' is-live' : ''}`}
            {...(onPick && {
              role: 'button',
              tabIndex: 0,
              'aria-label': name,
              onClick: () => onPick(s.id),
              onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(s.id) } }
            })}
          >
            {onPick && <circle className="tour-net-hit" cx={x} cy={y + 8} r={r + 22} />}
            <g className="tour-net-pop" style={at(420 + i * 60)}>
              <circle className="tour-net-ring" cx={x} cy={y} r={r + 6} />
              <circle className="tour-net-node" cx={x} cy={y} r={r} />
              {main && wasSeen && <circle className="tour-net-shine" cx={x - r * 0.32} cy={y - r * 0.36} r={r * 0.28} />}
            </g>
            <text className={`tour-net-label${main ? ' is-main' : ''}`} x={x} y={y + r + (main ? 21 : 17)} style={at(620 + i * 60)}>{name}</text>
          </g>
        )
      })}
    </svg>
  )
}
