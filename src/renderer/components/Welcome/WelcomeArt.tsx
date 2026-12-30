/**
 * Artwork of the welcome screen: a word network drawn the way the Similitude
 * analysis draws one, each community of related words in a soft shape of its
 * colour. Drawn as SVG from theme tokens at the panel's real size, it stays
 * sharp on any screen and follows the light or dark theme.
 *
 * Everything that moves does so by transform and opacity (labiia/welcome.css),
 * and stays joined because of what it turns around: a community sways around
 * the central word, taking the edge that joins them, and an outer word sways
 * around its community's. The names turn the other way, so they stay level.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t } from '../../i18n'
import {
  BRIDGES, COMMUNITIES, communityOf, edgeKey, layoutNetwork, litBy,
  type CommunityId, type NetworkLayout, type Place, type WordId
} from './welcome-network'

/** A gentle curve: the control point sits off the middle of the edge. */
function curve(a: Place, b: Place, bend: number): string {
  const x = (a.x + b.x) / 2 - (b.y - a.y) * bend
  const y = (a.y + b.y) / 2 + (b.x - a.x) * bend
  return `M${a.x},${a.y}Q${x},${y} ${b.x},${b.y}`
}

const around = (p: Place): React.CSSProperties => ({ transformOrigin: `${p.x}px ${p.y}px` })
const after = (ms: number, p?: Place): React.CSSProperties => ({ animationDelay: `${ms}ms`, ...(p && around(p)) })

/** `pointed`: the community lit from outside, by the subject being pointed at. */
export function WelcomeArt({ pointed }: { pointed: CommunityId | null }): JSX.Element {
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [resting, setResting] = useState(false)

  useLayoutEffect(() => {
    const el = frame.current!
    const measure = (): void => setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  // The movement rests while the person is in another program, so an open
  // welcome screen costs the computer nothing.
  useEffect(() => {
    const rest = (): void => setResting(true)
    const move = (): void => setResting(false)
    window.addEventListener('blur', rest)
    window.addEventListener('focus', move)
    return () => {
      window.removeEventListener('blur', rest)
      window.removeEventListener('focus', move)
    }
  }, [])

  return (
    <div ref={frame} className={resting ? 'welcome-art is-resting' : 'welcome-art'}>
      {size && size.width > 0 && size.height > 0 && <Network width={size.width} height={size.height} pointed={pointed} />}
    </div>
  )
}

function Network({ width, height, pointed }: { width: number; height: number; pointed: CommunityId | null }): JSX.Element {
  const layout = useMemo(() => layoutNetwork(width, height), [width, height])
  const [hovered, setActive] = useState<WordId | null>(null)
  const active = hovered ?? pointed
  const lit = useMemo(() => (active ? litBy(active) : null), [active])
  const { places, scale } = layout
  const core = places.analysis

  const word = (id: WordId): string => (lit && !lit.words.has(id) ? ' is-dim' : '')
  const edge = (a: WordId, b: WordId): string => (lit ? (lit.edges.has(edgeKey(a, b)) ? ' is-lit' : ' is-dim') : '')
  const dimmedShape = (id: CommunityId): string =>
    active && communityOf(active)?.id !== id ? ' is-dim' : ''
  const pointer = (id: WordId) => ({
    onPointerEnter: () => setActive(id),
    onPointerLeave: () => setActive((was) => (was === id ? null : was))
  })

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={t('labiia.welcome.aNetworkOfRelatedWords')}
    >
      {COMMUNITIES.map((c, i) => {
        const [a, b] = c.leaves.map((l) => places[l.id])
        const hub = places[c.id]
        return (
          <g key={c.id} data-family={c.family} className={`welcome-sway welcome-sway-${c.id}`} style={around(core)}>
            <g className={`welcome-fade${dimmedShape(c.id)}`}>
              <path
                className="welcome-shape"
                d={`M${hub.x},${hub.y}L${a.x},${a.y}L${b.x},${b.y}Z`}
                strokeWidth={82 * scale}
                style={after(760 + i * 90, hub)}
              />
            </g>
          </g>
        )
      })}

      {BRIDGES.map(([a, b]) => <Bridge key={a} from={places[a]} to={places[b]} scale={scale} state={edge(a, b)} />)}

      {COMMUNITIES.map((c, i) => {
        const hub = places[c.id]
        return (
          <g key={c.id} data-family={c.family} className={`welcome-sway welcome-sway-${c.id}`} style={around(core)}>
            <g className={`welcome-fade${edge('analysis', c.id)}`}>
              <path className="welcome-edge welcome-grow" d={curve(core, hub, 0.12)} strokeWidth={4 * scale} style={after(180 + i * 90, core)} />
            </g>
            {c.leaves.map((l, j) => {
              const p = places[l.id]
              const delay = 640 + i * 90 + j * 70
              return (
                <g key={l.id} className={`welcome-sway welcome-sway-leaf-${j}`} style={around(hub)}>
                  <g className={`welcome-fade${edge(c.id, l.id)}`}>
                    <path className="welcome-edge welcome-grow" d={curve(hub, p, 0.12)} strokeWidth={(j === 0 ? 2.6 : 1.8) * scale} style={after(delay - 80, hub)} />
                  </g>
                  <g className={`welcome-fade${word(l.id)}`} data-family={l.family ?? c.family} data-word={l.id} {...pointer(l.id)}>
                    <Word id={l.id} place={p} layout={layout} delay={delay} level={[`leaf-${j}`, c.id]} above={c.side[1] < 0} />
                  </g>
                </g>
              )
            })}
            <Backing place={hub} scale={scale} delay={340 + i * 90} />
            <g className={`welcome-fade${word(c.id)}`} data-word={c.id} {...pointer(c.id)}>
              <Word id={c.id} place={hub} layout={layout} delay={340 + i * 90} level={[c.id]} main above={c.side[1] > 0} />
            </g>
          </g>
        )
      })}

      <Backing place={core} scale={scale} delay={60} />
      <g className={`welcome-fade${word('analysis')}`} data-family="sources" data-word="analysis" {...pointer('analysis')}>
        <Word id="analysis" place={core} layout={layout} delay={60} level={[]} main />
      </g>
    </svg>
  )
}

/** Keeps the edges that end under a word hidden while the word is dimmed. */
function Backing({ place, scale, delay }: { place: Place; scale: number; delay: number }): JSX.Element {
  return <circle className="welcome-backing welcome-pop" cx={place.x} cy={place.y} r={place.r + 7 * scale} style={after(delay, place)} />
}

/**
 * A straight dashed line whose dashes travel along it. It is one dash longer
 * than the gap and slides by exactly one dash, so the movement never jumps;
 * its ends slide underneath the two words it joins.
 */
function Bridge({ from, to, scale, state }: { from: Place; to: Place; scale: number; state: string }): JSX.Element {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
  const dash = 6 * scale
  return (
    <g transform={`translate(${from.x} ${from.y}) rotate(${angle})`}>
      <g className={`welcome-fade${state}`}>
        <g className="welcome-appear" style={after(1250)}>
          <line
            className="welcome-bridge"
            x1={0}
            y1={0}
            x2={length}
            y2={0}
            strokeWidth={1.7 * scale}
            strokeDasharray={`${dash} ${dash}`}
            style={{ '--welcome-dash': `${dash * 2}px` } as React.CSSProperties}
          />
        </g>
      </g>
    </g>
  )
}

interface WordProps {
  id: WordId
  place: Place
  layout: NetworkLayout
  delay: number
  /** The movements it is inside of, undone for its name. */
  level: string[]
  main?: boolean
  /** The name goes over the dot instead of under it, away from the edges. */
  above?: boolean
}

function Word({ id, place, layout, delay, level, main, above }: WordProps): JSX.Element {
  const { scale, font } = layout
  const size = id === 'analysis' ? font.core : main ? font.hub : font.leaf
  const gap = place.r + (main ? 12 : 6) * scale
  const name = (
    <text x={place.x} y={above ? place.y - gap - size * 0.12 : place.y + gap + size * 0.86} textAnchor="middle" className={main ? 'welcome-word is-main' : 'welcome-word'} style={{ fontSize: size }}>
      {t(`labiia.welcome.word.${id}`)}
    </text>
  )
  return (
    <g className="welcome-pop" style={after(delay, place)}>
      {/* The pointer finds a small word without having to aim at its dot. */}
      <circle className="welcome-reach" cx={place.x} cy={place.y + size * (above ? -0.6 : 0.6)} r={place.r + size * 1.5} />
      <g className="welcome-dot" style={around(place)}>
        {main && <circle className="welcome-ring" cx={place.x} cy={place.y} r={place.r + 7 * scale} strokeWidth={2 * scale} />}
        <circle className="welcome-node" cx={place.x} cy={place.y} r={place.r} />
      </g>
      {level.reduce((inside, turn) => <g className={`welcome-sway welcome-level welcome-sway-${turn}`} style={around(place)}>{inside}</g>, name)}
    </g>
  )
}
