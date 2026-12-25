/**
 * Help → Guided tour: walks through the real window, one stop at a time.
 *
 * A veil dims the window except for what the stop explains; a card with a
 * small moving picture stands beside it, joined to it by a thread. Light,
 * card and thread share one spring, so they travel together from one stop to
 * the next. The tour opens the ribbon tab and the panel a stop needs and puts
 * everything back as it was on leaving. It never touches the project.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Icon, faRotateCcw, faXmark } from '../../components/Icon'
import type { useRibbon } from '../../components/Toolbar/Ribbon'
import { isMac } from '../../utils/platform'
import { keepTabInside } from '../cases/speakers-modal'
import { padded, placeCard, spring, thread, union, type Placement, type Rect, type Size } from './geometry'
import { SCENES } from './scenes'
import { stillness } from './stillness'
import { CHAPTERS, STOPS, type Stop, type StopId } from './stops'
import { Closing, Opening } from './Theatre'
import { closeTour, finishTour, markSeen, useTour } from './tour-store'
import './tour.css'

interface Props {
  ribbon: ReturnType<typeof useRibbon>
  panels: Record<'documents' | 'codes', boolean>
  togglePanel: (id: 'documents' | 'codes') => void
}

export function TourHost(props: Props) {
  return useTour((s) => s.open) ? createPortal(<Tour {...props} />, document.body) : null
}

type Scene = 'opening' | 'closing' | number
const LIGHTS = 3
const RADIUS = 11
/** How long the opening and closing screens take to give way (tour.css, tour-leave). */
const LEAVING = 460

function Tour({ ribbon, panels, togglePanel }: Props) {
  const { t } = useTranslation()
  const [scene, setScene] = useState<Scene>('opening')
  /** The full screen on its way out, over what comes next. */
  const [parting, setParting] = useState<'opening' | 'closing' | null>(null)
  const [ending, setEnding] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const now = useRef({ ribbon, panels, togglePanel })
  now.current = { ribbon, panels, togglePanel }
  /** The panels the tour opened. */
  const shown = useRef(new Set<'documents' | 'codes'>())

  // The window as it was, to be put back on leaving.
  const [was] = useState(() => ({ tab: ribbon.active.id, collapsed: ribbon.collapsed }))
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const opened = shown.current
    document.documentElement.setAttribute('data-tour', '')
    return () => {
      document.documentElement.removeAttribute('data-tour')
      const { ribbon: end, togglePanel: toggle } = now.current
      if (end.active.id !== was.tab) end.selectTab(was.tab)
      if (end.collapsed !== was.collapsed) end.toggleCollapsed()
      opened.forEach(toggle)
      opened.clear()
      if (before?.isConnected) before.focus()
    }
  }, [was])

  const stop = typeof scene === 'number' ? STOPS[scene] : null
  useEffect(() => {
    if (!stop) return
    const { ribbon: r, panels: p, togglePanel: toggle } = now.current
    if (stop.tab && r.active.id !== stop.tab) r.selectTab(stop.tab)
    for (const id of stop.id === 'window' ? ['documents', 'codes'] as const : stop.panel ? [stop.panel] : []) {
      if (!p[id] && !shown.current.has(id)) { shown.current.add(id); toggle(id) }
    }
    markSeen(stop.id)
  }, [stop])

  // The stops point at the ribbon's buttons, so a hidden ribbon is shown meanwhile.
  // After the stop's tab is chosen: choosing one in a hidden ribbon only lays it over the panels.
  const { collapsed, toggleCollapsed } = ribbon
  const walking = typeof scene === 'number'
  useEffect(() => { if (walking && collapsed) toggleCollapsed() }, [walking, collapsed, toggleCollapsed])

  const leave = useCallback(() => {
    setEnding(true)
    window.setTimeout(closeTour, stillness() ? 0 : 300)
  }, [])
  const go = useCallback((to: Scene) => {
    setScene((was) => {
      if (typeof was !== 'number' && typeof to === 'number') {
        setParting(was)
        window.setTimeout(() => setParting(null), stillness() ? 0 : LEAVING)
      }
      return to
    })
    if (to === 'closing') finishTour()
  }, [])
  const goTo = useCallback((id: StopId) => go(STOPS.findIndex((s) => s.id === id)), [go])
  const step = useCallback((by: 1 | -1) => {
    if (typeof scene !== 'number') return
    const next = scene + by
    if (next >= STOPS.length) go('closing')
    else if (next >= 0) go(next)
  }, [scene, go])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    // The window's own shortcuts wait until the tour is over.
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); return leave() }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); return step(1) }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); return step(-1) }
    keepTabInside(e, root.current)
  }

  const full = parting ?? (typeof scene === 'string' ? scene : null)
  return (
    <div
      ref={root}
      className={`tour${ending ? ' is-ending' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      aria-describedby="tour-text"
      onKeyDown={onKeyDown}
      // A click on the dimmed window keeps the keyboard here, so no shortcut reaches the project.
      tabIndex={-1}
    >
      <div className="tour-block" />
      <div className="tour-block tour-block-top" data-drag-region="" />
      {stop && <Walk key="walk" index={scene as number} stop={stop} step={step} goTo={goTo} leave={leave} />}
      {full === 'opening' && <Opening leaving={!!parting} onBegin={goTo} onLeave={leave} />}
      {full === 'closing' && <Closing leaving={!!parting} onPick={goTo} onLeave={leave} />}
      <div className="tour-spoken" aria-live="polite">{stop ? [`${t(`labiia.tour.stop.${stop.id}.title`)}.`, t(`labiia.tour.stop.${stop.id}.text`), ...(stop.points ?? []).map((p) => `${t(`labiia.tour.${stop.id}.${p}.name`)} ${t(`labiia.tour.${stop.id}.${p}.text`)}`)].join(' ') : ''}</div>
    </div>
  )
}

const viewSize = (): Size => ({ w: window.innerWidth, h: window.innerHeight })

/** The places a stop lights now, cut to what the window shows of them. */
function findLights(stop: Stop): Rect[] {
  const view = viewSize()
  return stop.lights.flatMap((selector, i) => {
    const found = [...document.querySelectorAll<HTMLElement>(selector)]
    const all = union(found.map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    }))
    if (!all) return []
    // Buttons past the ribbon's end, in a narrow window, are not to be lit over the panels.
    const strip = found[0].closest('.ribbon-scroll')?.getBoundingClientRect()
    const x = strip ? Math.max(all.x, strip.left) : all.x
    const w = strip ? Math.min(all.x + all.w, strip.right) - x : all.w
    return w > 0 ? [padded({ ...all, x, w }, i === 0 && stop.placement !== 'inside' && stop.placement !== 'right' ? 7 : 1, view)] : []
  }).slice(0, LIGHTS)
}

/**
 * A list rarely ends at the edge of its panel: the row cut in half there would
 * be lit as if it were part of the subject. It is hidden while the panel is lit.
 */
function hideCutRows(lights: string[]): () => void {
  const panels = lights.filter((l) => l.includes('data-panel-id')).flatMap((l) => [...document.querySelectorAll<HTMLElement>(l)])
  const lists = panels.flatMap((panel) => {
    const list = panel.querySelector('[role="treeitem"]')?.closest<HTMLElement>('.panel-content')
    return list ? [list] : []
  })
  for (const list of lists) {
    const { top, bottom } = list.getBoundingClientRect()
    let above = 0
    let below = 0
    for (const row of list.querySelectorAll('[role="treeitem"]')) {
      const r = row.getBoundingClientRect()
      if (r.top < top - 1 && r.bottom > top) above = Math.max(above, r.bottom - top)
      if (r.top < bottom && r.bottom > bottom + 1) below = Math.max(below, bottom - r.top)
    }
    const clip = above || below ? `inset(${above.toFixed(1)}px 0 ${below.toFixed(1)}px 0)` : ''
    if (list.style.clipPath !== clip) list.style.clipPath = clip
  }
  return () => lists.forEach((list) => { list.style.clipPath = '' })
}

/** In a narrow window the ribbon scrolls: bring the stop's buttons into it, all of them if they fit. */
function reveal(selector: string): boolean {
  const found = [...document.querySelectorAll<HTMLElement>(selector)]
  const scroll = found[0]?.closest('.ribbon-scroll')
  if (!found.length) return false
  if (!scroll) return true
  const strip = scroll.getBoundingClientRect()
  const left = found[0].getBoundingClientRect().left - strip.left - 12
  const right = found[found.length - 1].getBoundingClientRect().right - strip.right + 12
  if (left < 0) scroll.scrollLeft += left
  else if (right > 0) scroll.scrollLeft += Math.min(left, right)
  return true
}

interface WalkProps { index: number; stop: Stop; step: (by: 1 | -1) => void; goTo: (id: StopId) => void; leave: () => void }

function Walk({ index, stop, step, goTo, leave }: WalkProps) {
  const holeRefs = useRef<(SVGRectElement | null)[]>([])
  const ringRefs = useRef<(SVGRectElement | null)[]>([])
  const threadRef = useRef<SVGPathElement>(null)
  const knotRefs = useRef<(SVGCircleElement | null)[]>([])
  const cardRef = useRef<HTMLDivElement>(null)
  const insideRef = useRef<HTMLDivElement>(null)
  const revealed = useRef(false)
  /** Gives the lit lists their cut rows back. */
  const whole = useRef<() => void>(() => {})
  // x, y, w, h of each light; then x, y, height of the card.
  const motion = useRef({ now: [] as number[], speed: [] as number[], goal: [] as number[], side: 'centre' as Placement, frame: 0, last: 0 })

  const paint = useCallback(() => {
    const { now, side } = motion.current
    if (!now.length) return
    const lights = Array.from({ length: LIGHTS }, (_, i): Rect => ({ x: now[i * 4], y: now[i * 4 + 1], w: now[i * 4 + 2], h: now[i * 4 + 3] }))
    lights.forEach((l, i) => {
      for (const rect of [holeRefs.current[i], ringRefs.current[i]]) {
        if (!rect) continue
        const show = l.w > 2 && l.h > 2
        rect.style.display = show ? '' : 'none'
        if (!show) continue
        rect.setAttribute('x', String(l.x)); rect.setAttribute('y', String(l.y))
        rect.setAttribute('width', String(l.w)); rect.setAttribute('height', String(l.h))
        rect.setAttribute('rx', String(Math.min(RADIUS, l.w / 2, l.h / 2)))
      }
    })
    const card = cardRef.current
    if (!card) return
    const box = { x: now[LIGHTS * 4], y: now[LIGHTS * 4 + 1], w: card.offsetWidth, h: now[LIGHTS * 4 + 2] }
    card.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`
    card.style.height = `${box.h}px`
    const line = lights[0].w > 2 ? thread(lights[0], box, side) : null
    threadRef.current?.setAttribute('d', line?.d ?? '')
    ;[line?.from, line?.to].forEach((p, i) => {
      const knot = knotRefs.current[i]
      if (!knot) return
      knot.style.display = p ? '' : 'none'
      if (p) { knot.setAttribute('cx', String(p[0])); knot.setAttribute('cy', String(p[1])) }
    })
  }, [])

  const run = useCallback(() => {
    const m = motion.current
    if (m.frame) return
    m.last = performance.now()
    const tick = (time: number): void => {
      const moving = spring(m.now, m.speed, m.goal, (time - m.last) / 1000)
      m.last = time
      paint()
      m.frame = moving ? requestAnimationFrame(tick) : 0
    }
    m.frame = requestAnimationFrame(tick)
  }, [paint])

  const aim = useCallback(() => {
    const card = cardRef.current
    const inside = insideRef.current
    if (!card || !inside) return
    // Once per stop, and only when its tab is drawn: the person may scroll the ribbon afterwards.
    if (!revealed.current) revealed.current = reveal(stop.lights[0])
    const view = viewSize()
    whole.current = hideCutRows(stop.lights)
    const lights = findLights(stop)
    const place = placeCard(lights[0] ?? null, { w: card.offsetWidth, h: Math.min(inside.offsetHeight + 2, view.h - 24) }, view, stop.placement)
    const m = motion.current
    const goal = [
      ...Array.from({ length: LIGHTS }, (_, i) => {
        const l = lights[i]
        // A light this stop does not use closes in the middle of the first.
        const rest = lights[0] ?? { x: view.w / 2, y: view.h / 2, w: 0, h: 0 }
        return l ? [l.x, l.y, l.w, l.h] : [rest.x + rest.w / 2, rest.y + rest.h / 2, 0, 0]
      }).flat(),
      place.x, place.y, place.h
    ]
    m.side = place.side
    if (m.goal.length && goal.every((v, i) => Math.abs(v - m.goal[i]) < 0.5)) {
      // Whatever stopped the movement on its way, the lights still have to get there.
      if (m.now.some((v, i) => v !== m.goal[i])) run()
      return
    }
    m.goal = goal
    if (!m.now.length || stillness()) {
      m.now = [...goal]
      // The first card rises a little into its place, and the first light opens from its middle.
      if (!stillness()) {
        m.now[LIGHTS * 4 + 1] += 36
        for (let i = 0; i < LIGHTS; i++) {
          m.now[i * 4] += goal[i * 4 + 2] * 0.12; m.now[i * 4 + 2] *= 0.76
          m.now[i * 4 + 1] += goal[i * 4 + 3] * 0.12; m.now[i * 4 + 3] *= 0.76
        }
      }
      m.speed = goal.map(() => 0)
      paint()
    }
    run()
  }, [stop, paint, run])

  // Aim now, once the tab and panel a stop asked for are drawn, and whenever
  // the window or its parts change size or place while the stop is on.
  useLayoutEffect(() => {
    revealed.current = false
    aim()
    paint()
    const frames = [requestAnimationFrame(() => aim())]
    const often = window.setInterval(aim, 200)
    window.addEventListener('resize', aim)
    const size = new ResizeObserver(aim)
    if (insideRef.current) size.observe(insideRef.current)
    return () => {
      frames.forEach(cancelAnimationFrame)
      clearInterval(often)
      window.removeEventListener('resize', aim)
      size.disconnect()
      whole.current()
    }
  }, [aim, paint, stop])
  useEffect(() => {
    const m = motion.current
    return () => { cancelAnimationFrame(m.frame); m.frame = 0 }
  }, [])

  return (
    <div className="tour-walk" data-family={stop.family}>
      <svg className="tour-veil" aria-hidden>
        {/* A mask, not one path with holes: lights that cross on their way stay lit where they overlap. */}
        <mask id="tour-lights" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
          <rect width="100%" height="100%" fill="#fff" />
          {Array.from({ length: LIGHTS }, (_, i) => <rect key={i} ref={(el) => { holeRefs.current[i] = el }} fill="#000" />)}
        </mask>
        <rect className="tour-veil-shade" width="100%" height="100%" mask="url(#tour-lights)" />
        <g key={stop.id}>
          {Array.from({ length: LIGHTS }, (_, i) => <rect key={i} ref={(el) => { ringRefs.current[i] = el }} className={`tour-ring${i ? ' tour-ring-second' : ''}`} pathLength={1} />)}
          <path ref={threadRef} className="tour-line-to" pathLength={1} />
          {[0, 1].map((i) => <circle key={i} ref={(el) => { knotRefs.current[i] = el }} className="tour-knot" r={5} style={{ animationDelay: `${i ? 760 : 420}ms` }} />)}
        </g>
      </svg>
      <div ref={cardRef} className="tour-card">
        <div ref={insideRef}><Card index={index} stop={stop} step={step} goTo={goTo} leave={leave} /></div>
      </div>
    </div>
  )
}

const keyName = (k: string): string => (isMac ? { Ctrl: '⌘', Alt: '⌥' }[k] ?? k : k)

function Card({ index, stop, step, goTo, leave }: WalkProps) {
  const { t } = useTranslation()
  const [again, setAgain] = useState(0)
  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => next.current?.focus({ preventScroll: true }), [stop])
  const Picture = SCENES[stop.id]
  const last = index === STOPS.length - 1
  return (
    <>
      <div className={`tour-stage${stop.points ? ' is-tall' : ''}`}>
        <div key={`${stop.id}-${again}`} className="tour-scene"><Picture /></div>
        <button type="button" className="tour-again" aria-label={t('labiia.tour.again')} title={t('labiia.tour.again')} onClick={() => setAgain((n) => n + 1)}><Icon icon={faRotateCcw} /></button>
        <button type="button" className="tour-close" aria-label={t('labiia.tour.leave')} title={t('labiia.tour.leave')} onClick={leave}><Icon icon={faXmark} /></button>
      </div>
      <div key={stop.id} className="tour-words">
        <h2 id="tour-title">{t(`labiia.tour.stop.${stop.id}.title`)}</h2>
        <p id="tour-text">{t(`labiia.tour.stop.${stop.id}.text`)}</p>
        {stop.points && (
          <ul className="tour-points">
            {stop.points.map((p) => <li key={p}><strong>{t(`labiia.tour.${stop.id}.${p}.name`)}</strong> {t(`labiia.tour.${stop.id}.${p}.text`)}</li>)}
          </ul>
        )}
        {stop.keys && (
          <ul className="tour-keys">
            {stop.keys.map((k) => (
              <li key={k.id}>{k.combo.split('+').map((key) => <kbd key={key}>{keyName(key)}</kbd>)}<span>{t(`labiia.tour.keys.${k.id}`)}</span></li>
            ))}
          </ul>
        )}
      </div>
      <Path index={index} goTo={goTo} />
      <div className="tour-moves">
        <button type="button" className="tour-quiet" onClick={() => step(-1)} disabled={index === 0}>{t('labiia.tour.back')}</button>
        <button ref={next} type="button" className="tour-go" onClick={() => step(1)}>{last ? t('labiia.tour.finish') : t('labiia.tour.next')}</button>
      </div>
    </>
  )
}

const STEP = 27
const pathY = (i: number): number => 13 + Math.sin(i * 1.15) * 5.5

/** The way so far, as a thread of points: each is a stop, in its chapter's colour, and takes the person there. */
function Path({ index, goTo }: { index: number; goTo: (id: StopId) => void }) {
  const { t } = useTranslation()
  const seen = useTour((s) => s.seen)
  const width = STEP * (STOPS.length - 1) + 24
  const x = (i: number): number => 12 + i * STEP
  return (
    <nav className="tour-path" aria-label={t('labiia.tour.map')} style={{ width }}>
      <svg width={width} height={26} aria-hidden>
        {STOPS.slice(1).map((s, i) => {
          const same = STOPS[i].chapter === s.chapter
          const mid = (x(i) + x(i + 1)) / 2
          return <path key={s.id} data-family={CHAPTERS.find((c) => c.id === s.chapter)!.family} className={`tour-path-edge${same ? '' : ' is-bridge'}${i < index ? ' is-done' : ''}`} d={`M${x(i)},${pathY(i)}C${mid},${pathY(i)} ${mid},${pathY(i + 1)} ${x(i + 1)},${pathY(i + 1)}`} />
        })}
      </svg>
      {STOPS.map((s, i) => {
        const name = t(`labiia.tour.stop.${s.id}.short`)
        return (
          <button
            key={s.id}
            type="button"
            tabIndex={-1}
            data-family={CHAPTERS.find((c) => c.id === s.chapter)!.family}
            className={`tour-path-stop${seen.includes(s.id) ? ' is-seen' : ''}`}
            aria-current={i === index ? 'step' : undefined}
            aria-label={name}
            style={{ left: x(i), top: pathY(i) }}
            onClick={() => goTo(s.id)}
          >
            <i />
            <span className="tour-path-name">{name}</span>
          </button>
        )
      })}
    </nav>
  )
}
