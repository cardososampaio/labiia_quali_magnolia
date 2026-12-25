/**
 * The tour's opening and closing screens, over the whole window.
 *
 * The opening does, in a few seconds, what the program is for: an interview
 * is read, phrases are marked, and the marks fly off to become the first
 * points of a network. The closing screen shows that network again, now as a
 * map of what was seen, and says where to go next.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, faXmark } from '../../components/Icon'
import { exampleApi } from '../example-project/api'
import { openExampleProject } from '../example-project/ExampleProjectDialog'
import { manualUrl } from '../config'
import { LANDING, TourNetwork } from './TourNetwork'
import { passageParts, PASSAGE_CODES, PASSAGE_FAMILIES } from './scenes'
import { STOPS, type StopId } from './stops'
import { useTour } from './tour-store'
import { stillness } from './stillness'

/** The opening's acts and when each begins. */
type Act = 'read' | 'mark' | 'fly' | 'rest'
const ACTS: [Act, number][] = [['mark', 1500], ['fly', 4200], ['rest', 5000]]

interface OpeningProps { onBegin: (at: StopId) => void; onLeave: () => void; leaving: boolean }

export function Opening({ onBegin, onLeave, leaving }: OpeningProps) {
  const { t } = useTranslation()
  const [act, setAct] = useState<Act>(() => (stillness() ? 'rest' : 'read'))
  const stage = useRef<HTMLDivElement>(null)
  const begin = useRef<HTMLButtonElement>(null)
  const left = useTour((s) => s.left)
  const resume = left && left !== STOPS[0].id ? left : null
  const parts = passageParts(t('labiia.tour.passage'))
  // The points wait for the phrases to land; after a skipped opening they are drawn at once.
  const flew = useRef(false)
  if (act === 'fly') flew.current = true

  useEffect(() => {
    if (stillness()) return
    const timers = ACTS.map(([next, ms]) => window.setTimeout(() => setAct((now) => (now === 'rest' ? now : next)), ms))
    return () => timers.forEach(clearTimeout)
  }, [])
  useEffect(() => { if (act === 'rest') begin.current?.focus() }, [act])

  // The marked phrases become the network's first points: a copy of each
  // flies from where it is read to where its point will be drawn.
  useLayoutEffect(() => {
    if (act !== 'fly') return
    const box = stage.current
    if (!box) return
    const origin = box.getBoundingClientRect()
    const flights = [...box.querySelectorAll<HTMLElement>('[data-phrase]')].flatMap((phrase, i) => {
      const node = box.querySelector<SVGCircleElement>(`[data-stop="${LANDING[i]}"] .tour-net-node`)
      if (!node) return []
      // Its longest line, when the window breaks it in two.
      const a = [...phrase.getClientRects()].sort((p, q) => q.width - p.width)[0]
      // The network is laid out already; only its drawing waits.
      const svg = node.ownerSVGElement!
      const map = svg.getScreenCTM()!
      const x = node.cx.baseVal.value * map.a + map.e
      const y = node.cy.baseVal.value * map.d + map.f
      const r = node.r.baseVal.value * map.a
      const ghost = document.createElement('span')
      ghost.className = 'tour-ghost'
      ghost.dataset.family = PASSAGE_FAMILIES[i]
      // It leaves with the name of its code, which fades as it becomes a point.
      const name = document.createElement('b')
      name.textContent = phrase.querySelector('em')?.textContent ?? ''
      ghost.append(name)
      box.append(ghost)
      const place = (left: number, top: number, width: number, height: number, radius: number): Keyframe =>
        ({ left: `${left - origin.left}px`, top: `${top - origin.top}px`, width: `${width}px`, height: `${height}px`, borderRadius: `${radius}px` })
      const flight = ghost.animate(
        [{ ...place(a.left, a.top, a.width, a.height, 5), opacity: 0.5 }, { opacity: 1, offset: 0.25 }, { ...place(x - r, y - r, r * 2, r * 2, r), opacity: 1 }],
        { duration: 1050, delay: i * 120, easing: 'cubic-bezier(.62,.02,.18,1)', fill: 'both' }
      )
      return [{ ghost, flight }]
    })
    return () => { flights.forEach(({ ghost, flight }) => { void flight.finished.catch(() => {}).then(() => ghost.remove()) }) }
  }, [act])

  const skip = useCallback(() => setAct('rest'), [])
  return (
    <div
      ref={stage}
      className={`tour-theatre is-${act}${leaving ? ' is-leaving' : ''}`}
      onKeyDown={(e) => { if (act !== 'rest' && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); skip() } }}
      onClick={() => { if (act !== 'rest') skip() }}
    >
      {act !== 'rest' && (
        <div className="tour-reading" aria-hidden>
          <p>
            {parts.map((p, i) => (p.phrase < 0
              ? <Words key={i} text={p.text} from={i} />
              : (
                <span key={i} data-phrase={p.phrase} data-family={PASSAGE_FAMILIES[p.phrase]} className="tour-reading-phrase" style={{ '--at': `${p.phrase * 620}ms` } as React.CSSProperties}>
                  <Words text={p.text} from={i} />
                  <em>{t(`labiia.tour.code.${PASSAGE_CODES[p.phrase]}`)}</em>
                </span>
              )))}
          </p>
        </div>
      )}
      <div className="tour-theatre-side">
        <h1 id="tour-title">{t('labiia.tour.opening.title')}</h1>
        <p id="tour-text">{t('labiia.tour.opening.lead')}</p>
        <div className="tour-theatre-actions">
          <button ref={begin} type="button" className="tour-go" onClick={() => onBegin(resume ?? STOPS[0].id)}>
            {resume ? t('labiia.tour.opening.resume', { stop: t(`labiia.tour.stop.${resume}.short`) }) : t('labiia.tour.opening.begin')}
          </button>
          {resume && <button type="button" className="tour-quiet" onClick={() => onBegin(STOPS[0].id)}>{t('labiia.tour.opening.again')}</button>}
          <button type="button" className="tour-quiet" onClick={onLeave}>{t('labiia.tour.opening.notNow')}</button>
        </div>
        {/* i18n-ignore: the name on the key */}
        <p className="tour-theatre-note"><kbd>←</kbd><kbd>→</kbd> {t('labiia.tour.keys.move')} <kbd>Esc</kbd> {t('labiia.tour.keys.leave')}</p>
      </div>
      <div className="tour-theatre-map" aria-hidden>
        {/* Laid out from the start, so the phrases know where to land. */}
        <TourNetwork key={act === 'fly' || act === 'rest' ? 'drawn' : 'waiting'} delay={flew.current ? 560 : 0} />
      </div>
      {act !== 'rest' && <button type="button" className="tour-quiet tour-theatre-skip" autoFocus onClick={skip}>{t('labiia.tour.opening.skip')}</button>}
    </div>
  )
}

/** Words that come in one after the other, as they are read. */
function Words({ text, from }: { text: string; from: number }) {
  return <>{text.split(/(\s+)/).map((w, i) => (w.trim() ? <span key={i} className="tour-word-in" style={{ animationDelay: `${120 + from * 170 + i * 26}ms` }}>{w}</span> : w))}</>
}

interface ClosingProps { onPick: (id: StopId) => void; onLeave: () => void; leaving: boolean }

export function Closing({ onPick, onLeave, leaving }: ClosingProps) {
  const { t, i18n } = useTranslation()
  const seen = useTour((s) => s.seen)
  const [example, setExample] = useState(false)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    exampleApi.status().then((s) => setExample(s.packaged || !!s.copy)).catch(() => {})
  }, [])
  useEffect(() => first.current?.focus(), [example])
  const all = seen.length === STOPS.length
  return (
    <div className={`tour-theatre is-rest is-closing${leaving ? ' is-leaving' : ''}`}>
      <button type="button" className="tour-close tour-theatre-close" aria-label={t('common.close')} title={t('common.close')} onClick={onLeave}><Icon icon={faXmark} /></button>
      <div className="tour-theatre-side">
        <h1 id="tour-title">{t('labiia.tour.closing.title')}</h1>
        <p id="tour-text">{all ? t('labiia.tour.closing.all') : t('labiia.tour.closing.some', { seen: seen.length, total: STOPS.length })}</p>
        <div className="tour-theatre-actions is-stacked">
          {example && (
            <button ref={first} type="button" className="tour-go" onClick={() => { onLeave(); openExampleProject() }}>{t('labiia.example.open')}</button>
          )}
          <button ref={example ? undefined : first} type="button" className={example ? 'tour-quiet' : 'tour-go'} onClick={onLeave}>{t('labiia.tour.closing.work')}</button>
          <button type="button" className="tour-quiet" onClick={() => window.open(manualUrl(i18n.language), '_blank')}>{t('labiia.tour.closing.manual')}</button>
        </div>
        {example && <p className="tour-theatre-note">{t('labiia.tour.closing.exampleNote')}</p>}
      </div>
      <div className="tour-theatre-map"><TourNetwork seen={seen} onPick={onPick} /></div>
    </div>
  )
}
