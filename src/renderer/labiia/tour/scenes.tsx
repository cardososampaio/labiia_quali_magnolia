/**
 * The small moving pictures of the guided tour, one per stop. Each tells in
 * a few seconds what the stop's actions do, once, and rests on its result.
 * Drawn from the theme's tokens and the ribbon's family colours, so they
 * belong to the same screen they explain, light or dark.
 */
import { useState, type CSSProperties, type ReactNode, type SVGProps } from 'react'
import { useTranslation } from 'react-i18next'
import {
  faBook, faBookOpenText, faBookmark, faChartColumn, faCheck, faFileAlt, faFileSpreadsheet, faFolder, faHeadphones, faImage, faMagnifyingGlass,
  faNotebookPen, faQuoteLeft, faSparkles, faTag, faUser, faVideo, faXmark, type IconComponent
} from '../../components/Icon'
import { formatNumber, formatPercent } from '../../i18n'
import type { StopId } from './stops'

type Vars = Record<`--${string}`, string | number>
type Move = 'in' | 'pop' | 'draw' | 'sweep' | 'out' | 'via' | 'fade'

/** One movement, or several in a row, as an inline style. */
const move = (name: Move, delay: number, ms = 560, vars: Vars = {}): CSSProperties =>
  ({ animation: `tour-${name} ${ms}ms var(--tour-ease) ${delay}ms both`, ...vars }) as CSSProperties
const from = (dx: number, dy: number, more: Vars = {}): Vars => ({ '--dx': `${dx}px`, '--dy': `${dy}px`, ...more })

const Svg = ({ children }: { children: ReactNode }) => <svg className="tour-svg" viewBox="0 0 420 200" aria-hidden>{children}</svg>

/** Put at a place, then moved: the place and the movement each have an element. */
function At({ x, y, style, children, ...rest }: { x: number; y: number; style?: CSSProperties } & Omit<SVGProps<SVGGElement>, 'x' | 'y' | 'style'>) {
  return <g transform={`translate(${x} ${y})`} {...rest}><g className="tour-m" style={style}>{children}</g></g>
}

const Paper = ({ w, h, r = 7 }: { w: number; h: number; r?: number }) => <rect className="tour-paper" width={w} height={h} rx={r} />
const Line = ({ x, y, w, h = 5, className = 'tour-line', style }: { x: number; y: number; w: number; h?: number; className?: string; style?: CSSProperties }) =>
  <rect className={`${className} tour-m-start`} x={x} y={y} width={w} height={h} rx={h / 2} style={style} />

/** A coloured tile with a white glyph, as in the ribbon. */
function Tile({ icon: Glyph, size = 30, family, tone }: { icon: IconComponent; size?: number; family?: string; tone?: string }) {
  const g = size * 0.58
  return (
    <g data-family={family} style={tone ? ({ '--family': tone } as CSSProperties) : undefined}>
      <rect className="tour-tile" width={size} height={size} rx={size * 0.25} />
      <rect className="tour-tile-light" width={size} height={size * 0.6} rx={size * 0.25} />
      <Glyph x={(size - g) / 2} y={(size - g) / 2} width={g} height={g} color="#fff" strokeWidth={2.1} />
    </g>
  )
}

const Glyph = ({ icon: Drawn, x, y, size, className = 'tour-glyph', color }: { icon: IconComponent; x: number; y: number; size: number; className?: string; color?: string }) =>
  <Drawn x={x} y={y} width={size} height={size} className={className} color={color} strokeWidth={2.1} />

const Cursor = () => <path className="tour-cursor" d="M0 0V16.5L4.3 12.6L7.2 18.8L10 17.5L7.1 11.5L12.7 11.1Z" />

const Tick = ({ r = 9 }: { r?: number }) => (
  <g>
    <circle className="tour-ok" r={r} />
    <path d={`M${-r * 0.42},${r * 0.04}L${-r * 0.1},${r * 0.36}L${r * 0.46},${-r * 0.3}`} fill="none" stroke="#fff" strokeWidth={r * 0.24} strokeLinecap="round" strokeLinejoin="round" />
  </g>
)

// ─── Gather ────────────────────────────────────────────────────────────────

function WindowScene() {
  const tiles = ['sources', 'sources', 'sources', 'coding', 'coding', 'coding', 'query']
  return (
    <Svg>
      <At x={66} y={16} style={move('in', 0, 700, from(0, 14, { '--s': 0.96 }))}>
        <rect className="tour-shell" width={288} height={170} rx={10} />
        <g className="tour-m" style={move('in', 260, 520, from(0, -16))}>
          <path className="tour-paper" d="M0.5 36.5V10A9.5 9.5 0 0 1 10 0.5H278A9.5 9.5 0 0 1 287.5 10V36.5Z" />
          {tiles.map((f, i) => (
            <g key={i} transform={`translate(${14 + i * 25} 10)`} data-family={f}>
              <rect className="tour-tile tour-m" width={17} height={17} rx={4.5} style={move('pop', 480 + i * 60, 420)} />
            </g>
          ))}
        </g>
        {[43, 97].map((y, i) => (
          <At key={y} x={7} y={y} style={move('in', 700 + i * 140, 560, from(-26, 0))}>
            <Paper w={72} h={48} r={5} />
            {[0, 1, 2].map((row) => (
              <g key={row} data-family={i ? ['coding', 'lexical', 'query'][row] : 'sources'}>
                <rect className="tour-tile" x={8} y={9 + row * 12} width={7} height={7} rx={2} />
                <Line x={20} y={10.5 + row * 12} w={[40, 32, 36][row]} h={4} />
              </g>
            ))}
          </At>
        ))}
        <At x={85} y={43} style={move('in', 980, 560, from(26, 0))}>
          <Paper w={196} h={102} r={5} />
          {[150, 168, 120, 160, 96].map((w, i) => <Line key={i} x={24} y={16 + i * 16} w={w} h={5} style={move('sweep', 1240 + i * 80, 420)} />)}
        </At>
        {([['coding', 109, 73, 92], ['lexical', 157, 89, 72], ['query', 109, 105, 118]] as const).map(([f, x, y, w], i) => (
          <g key={f} data-family={f}>
            <Line className="tour-mark" x={x - 3} y={y - 0.5} w={w} h={11} style={move('sweep', 1800 + i * 260, 480)} />
            <rect className="tour-tile tour-m" x={271} y={y - 0.5} width={3.5} height={11} rx={1.7} style={move('fade', 2100 + i * 260, 300)} />
          </g>
        ))}
        <g className="tour-m" style={move('fade', 2500, 400)}>
          <g transform="translate(15 158.5)"><Tick r={5} /></g>
          <Line x={26} y={156} w={34} h={4.5} />
          <Line x={70} y={156} w={26} h={4.5} />
        </g>
      </At>
    </Svg>
  )
}

function ProjectScene() {
  const { t } = useTranslation()
  const parts: [IconComponent, string, number, number][] = [
    [faFileAlt, 'sources', 34, 34], [faTag, 'coding', 18, 112], [faBookmark, 'coding', 88, 150], [faChartColumn, 'analysis', 122, 18], [faQuoteLeft, 'query', 96, 78]
  ]
  const versions = [0, 1, 2, 3]
  return (
    <Svg>
      {parts.map(([icon, family, x, y], i) => (
        <g key={i}>
          <path className="tour-thread tour-m" data-family={family} pathLength={1} d={`M${x + 15},${y + 15}Q${(x + 215) / 2},${y + (i % 2 ? 26 : -6)} 214,96`} style={move('draw', 520 + i * 110, 700)} />
          <At x={x} y={y} style={move('pop', i * 90, 480)}><Tile icon={icon} family={family} /></At>
        </g>
      ))}
      <At x={186} y={42} style={move('pop', 700, 640)}>
        <path className="tour-paper tour-raised" d="M8 0.5H58L83.5 26V104A7.5 7.5 0 0 1 76 111.5H8A7.5 7.5 0 0 1 0.5 104V8A7.5 7.5 0 0 1 8 0.5Z" />
        <path className="tour-line" d="M58 0.5L83.5 26H63A5 5 0 0 1 58 21Z" />
        <g data-family="sources" transform="translate(27 38)"><Tile icon={faBookOpenText} /></g>
        {/* i18n-ignore: a file's ending */}
        <text className="tour-text tour-strong" x={42} y={92} textAnchor="middle">.qdpx</text>
      </At>
      <At x={270} y={150} style={move('pop', 1700, 460)}><Tick r={11} /></At>
      <g data-family="sources">
        <path className="tour-edge tour-m" pathLength={1} d="M322 40V160" style={move('draw', 1500, 700)} />
        {versions.map((v) => (
          <At key={v} x={322} y={40 + v * 40} style={move('pop', 1560 + v * 170, 420)}>
            <circle className={v === 3 ? 'tour-node' : 'tour-node-open'} r={v === 3 ? 7.5 : 5.5} />
          </At>
        ))}
        {versions.map((v) => <Line key={v} x={338} y={37 + v * 40} w={[38, 46, 34, 52][v]} h={6} style={move('sweep', 1640 + v * 170, 360)} />)}
        <path className="tour-thread tour-m" pathLength={1} d="M312 158C288 140 288 100 311 82" style={move('draw', 2500, 700)} />
        <path className="tour-thread tour-m" pathLength={1} d="M303.5 82.500L312 81.500L310 90" style={move('draw', 3050, 220)} />
      </g>
      <title>{t('labiia.tour.stop.project.title')}</title>
    </Svg>
  )
}

function SourcesScene() {
  const { t } = useTranslation()
  const kinds: [IconComponent, string, string][] = [
    [faFileAlt, '#185ABD', 'Word'], [faFileAlt, '#C42B1C', 'PDF'], [faImage, '#2E7D32', t('labiia.tour.scene.photo')], [faHeadphones, '#D46F0A', t('labiia.tour.scene.audio')],
    [faVideo, '#C2185B', t('labiia.tour.scene.video')], [faFileSpreadsheet, '#7A3FD6', t('labiia.tour.scene.sheet')], [faBook, '#B8860B', 'Zotero']
  ]
  return (
    <Svg>
      <g data-family="sources">
        <At x={22} y={96} style={move('in', 0, 600, from(0, 18))}>
          <path className="tour-tray-back" d="M0 10A8 8 0 0 1 8 2H112L126 16H368A8 8 0 0 1 376 24V84A8 8 0 0 1 368 92H8A8 8 0 0 1 0 84Z" />
        </At>
        {kinds.map(([icon, tone, label], i) => (
          <At key={label} x={38 + i * 50.5} y={76 + (i % 2) * 5} style={move('in', 420 + i * 130, 760, from((3 - i) * 26, -118, { '--r': `${(i - 3) * 14}deg`, '--s': 0.7 }))}>
            <rect className="tour-paper tour-raised" width={44} height={58} rx={6} />
            <g transform="translate(9 8)"><Tile icon={icon} size={26} tone={tone} /></g>
            <text className="tour-text" x={22} y={49} textAnchor="middle" fontSize={9.5}>{label}</text>
          </At>
        ))}
        <At x={22} y={96} style={move('in', 0, 600, from(0, 18))}>
          <path className="tour-tray" d="M0 44H376V84A8 8 0 0 1 368 92H8A8 8 0 0 1 0 84Z" />
          <Line x={18} y={64} w={92} h={7} className="tour-line-light" />
        </At>
      </g>
    </Svg>
  )
}

function DocumentsScene() {
  const { t } = useTranslation()
  // Which group each document goes to, and its place in the mixed list.
  const docs = [0, 1, 1, 0, 1, 0, 0, 1]
  const seat = [0, 0]
  return (
    <Svg>
      {[0, 1].map((g) => (
        <g key={g} data-family={g ? 'coding' : 'sources'}>
          <rect className="tour-halo tour-m" x={186} y={16 + g * 88} width={216} height={80} rx={12} style={move('fade', 1500, 500)} />
          <g className="tour-m" style={move('in', 1600, 500, from(-8, 0))}>
            <rect className="tour-tile" x={200} y={28 + g * 88} width={9} height={9} rx={3} />
            <text className="tour-text tour-strong" x={216} y={36.5 + g * 88}>{t(g ? 'labiia.tour.scene.groupB' : 'labiia.tour.scene.groupA')}</text>
          </g>
        </g>
      ))}
      <At x={22} y={16} style={move('in', 0, 560, from(-22, 0))}>
        <Paper w={128} h={168} r={8} />
        <g data-family="sources"><Glyph icon={faFolder} x={12} y={6} size={14} /></g>
        <Line x={32} y={10.5} w={58} h={6} />
      </At>
      {docs.map((g, i) => {
        const n = seat[g]++
        const x = 200 + n * 48
        const y = 46 + g * 88
        const homeX = 40
        const homeY = 40 + i * 17
        return (
          <g key={i}>
            <g transform={`translate(${homeX} ${homeY})`}>
              <rect className="tour-dash tour-m" width={12} height={12} rx={3} style={move('fade', 300 + i * 50, 300)} />
              <Line x={20} y={3.5} w={[62, 48, 70, 54, 66, 44, 58, 50][i]} h={5} style={move('sweep', 260 + i * 50, 360)} />
            </g>
            <At x={x} y={y} data-family={g ? 'coding' : 'sources'} style={move('via', 420 + i * 60, 1900, from(homeX - x - 11, homeY - y - 13, { '--s': 0.36 }))}>
              <rect className="tour-paper" width={36} height={40} rx={5} />
              <rect className="tour-tile" x={0} y={0} width={36} height={9} rx={4.5} />
              <Line x={7} y={16} w={22} h={3.5} />
              <Line x={7} y={23} w={16} h={3.5} />
              <Line x={7} y={30} w={20} h={3.5} />
            </At>
          </g>
        )
      })}
    </Svg>
  )
}

// ─── Code ──────────────────────────────────────────────────────────────────

/** The interview passage, cut where its catalogue text marks phrases: [[like this]]. */
export const passageParts = (text: string): { text: string; phrase: number }[] => {
  let phrase = 0
  return text.split(/(\[\[.*?\]\])/).filter(Boolean).map((part) =>
    part.startsWith('[[') ? { text: part.slice(2, -2), phrase: phrase++ } : { text: part, phrase: -1 })
}

export const PASSAGE_FAMILIES = ['sources', 'coding', 'lexical'] as const
export const PASSAGE_CODES = ['flood', 'warning', 'solidarity'] as const

/** The one to try: the selected phrase takes the code that is clicked, and the selection goes on. */
function CodingScene() {
  const { t } = useTranslation()
  const [given, setGiven] = useState<number[]>([])
  const parts = passageParts(t('labiia.tour.passage'))
  const count = parts.filter((p) => p.phrase >= 0).length
  const done = given.length >= count
  return (
    <div className="tour-try">
      <p className="tour-try-text">
        {parts.map((p, i) => {
          const code = p.phrase >= 0 ? given[p.phrase] : undefined
          return p.phrase < 0 ? <span key={i}>{p.text}</span> : (
            <span
              key={i}
              className={`tour-phrase${code !== undefined ? ' is-coded' : p.phrase === given.length ? ' is-selected' : ''}`}
              data-family={code !== undefined ? PASSAGE_FAMILIES[code] : undefined}
            >{p.text}</span>
          )
        })}
      </p>
      <div className="tour-try-codes" role="group" aria-label={t('labiia.tour.scene.tryCodes')}>
        {PASSAGE_CODES.map((id, i) => (
          <button key={id} type="button" className="tour-chip" data-family={PASSAGE_FAMILIES[i]} disabled={done} onClick={() => setGiven((g) => (g.length < count ? [...g, i] : g))}>
            <span className="tour-chip-pip" />
            {t(`labiia.tour.code.${id}`)}
            <span className="tour-chip-count" aria-hidden key={given.filter((g) => g === i).length}>{given.filter((g) => g === i).length || ''}</span>
          </button>
        ))}
      </div>
      <p className="tour-try-hint" role="status">
        {done ? t('labiia.tour.scene.tryDone') : t('labiia.tour.scene.tryNow')}
      </p>
    </div>
  )
}

function CodesScene() {
  const { t } = useTranslation()
  const rows: [string, string, number][] = [['flood', 'sources', 34], ['warning', 'coding', 21], ['solidarity', 'lexical', 47]]
  return (
    <Svg>
      <At x={54} y={18} style={move('in', 0, 560, from(-20, 0))}><Paper w={216} h={164} r={9} /></At>
      <g data-family="sources">
        <At x={74} y={36} style={move('in', 200, 460, from(-10, 0))}>
          <rect className="tour-tile" x={4} y={-3} width={14} height={14} rx={4} opacity={0.45} />
          <rect className="tour-tile" x={0} y={1} width={14} height={14} rx={4} />
          <text className="tour-text tour-strong" x={28} y={13} fontSize={13}>{t('labiia.tour.scene.category')}</text>
        </At>
        <path className="tour-edge tour-m" pathLength={1} d="M81 56V150" style={move('draw', 1000, 900)} />
      </g>
      {rows.map(([id, family, n], i) => (
        <g key={id} data-family={family}>
          <path className="tour-edge tour-m" data-family="sources" pathLength={1} d={`M81 ${76 + i * 34}H96`} style={move('draw', 1450 + i * 420, 260)} />
          <At x={98} y={62 + i * 34} style={move('via', 380 + i * 420, 1250, from(186, 20 - i * 26, { '--r': '5deg' }))}>
            <rect className="tour-paper tour-raised" width={158} height={27} rx={7} />
            <rect className="tour-tile" x={9} y={8} width={11} height={11} rx={3.5} />
            <text className="tour-text" x={28} y={17.500}>{t(`labiia.tour.code.${id}`)}</text>
            <text className="tour-text tour-muted tour-m" x={148} y={17.500} textAnchor="end" style={move('fade', 1650 + i * 420, 300)}>{n}</text>
          </At>
        </g>
      ))}
      <At x={226} y={148} style={move('via', 1220, 1250, from(186, -32))}>
        <g className="tour-m" style={move('out', 2700, 400, from(24, 18))}><Cursor /></g>
      </At>
    </Svg>
  )
}

function NotesScene() {
  const { t } = useTranslation()
  const ink = 'M26 47c8-9 12 8 20 0s10-8 17 0 12 7 20-1 13 8 21 1 13-7 21 0M26 71c9-8 13 7 21 0s12-8 20 0 11 7 19 0 10-8 18 0M26 95c7-8 12 8 20 0s12-7 19 0 12 7 20 0 13-7 22 0 9 5 14 1'
  return (
    <Svg>
      <g data-family="coding">
        <path className="tour-thread tour-m" pathLength={1} d="M196 112C218 128 214 74 238 72" style={move('draw', 2300, 700)} />
        <At x={34} y={20} style={move('in', 0, 640, from(-18, 16, { '--r': '-5deg' }))}>
          <Paper w={162} h={158} r={8} />
          <path className="tour-tile" d="M0 8A8 8 0 0 1 8 0H12V158H8A8 8 0 0 1 0 150Z" />
          <path className="tour-ink tour-m" pathLength={1} d={ink} style={move('draw', 600, 1900)} />
          <g transform="translate(26 118)"><Tile icon={faNotebookPen} size={24} /></g>
          <text className="tour-text tour-muted" x={58} y={134}>{t('labiia.tour.scene.memo')}</text>
        </At>
        <At x={238} y={30} style={move('in', 420, 640, from(24, 10, { '--r': '3deg' }))}>
          <Paper w={152} h={140} r={8} />
          <rect className="tour-tile" data-family="lexical" x={14} y={15} width={13} height={13} rx={4} />
          <text className="tour-text tour-strong" x={35} y={26}>{t('labiia.tour.code.solidarity')}</text>
          <line className="tour-rule" x1={14} x2={138} y1={41} y2={41} />
          {[0, 1].map((i) => (
            <g key={i}>
              <g className="tour-m" style={move('pop', 1300 + i * 450, 420)}>
                {i === 0
                  ? <path className="tour-yes" d="M15 60l4 4 7-8" />
                  : <path className="tour-no" d="M16 100l8 8M24 100l-8 8" />}
              </g>
              <text className="tour-text" x={34} y={64 + i * 44}>{t(i ? 'labiia.tour.scene.whenNot' : 'labiia.tour.scene.when')}</text>
              <Line x={34} y={72 + i * 44} w={i ? 72 : 92} h={5} style={move('sweep', 1450 + i * 450, 420)} />
            </g>
          ))}
        </At>
      </g>
    </Svg>
  )
}

// ─── Analyse ───────────────────────────────────────────────────────────────

function QueryScene() {
  const { t } = useTranslation()
  return (
    <Svg>
      <g data-family="sources"><circle className="tour-set tour-m" cx={98} cy={92} r={62} style={move('in', 0, 900, from(-46, 0))} /></g>
      <g data-family="lexical"><circle className="tour-set tour-m" cx={166} cy={92} r={62} style={move('in', 0, 900, from(46, 0))} /></g>
      <g data-family="query">
        <path className="tour-lens tour-m" d="M132 40.150A62 62 0 0 1 132 143.850A62 62 0 0 1 132 40.150Z" style={move('pop', 850, 520)} />
        <g className="tour-m" style={move('pop', 1100, 420)}><Glyph icon={faMagnifyingGlass} x={119} y={79} size={26} color="#fff" /></g>
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <path className="tour-thread tour-m" pathLength={1} d={`M150 ${84 + i * 8}C200 ${84 + i * 8} 206 ${40 + i * 56} 250 ${40 + i * 56}`} style={move('draw', 1300 + i * 200, 600)} />
            <At x={250} y={17 + i * 56} style={move('in', 1650 + i * 200, 560, from(-40, 0, { '--s': 0.9 }))}>
              <rect className="tour-paper tour-raised" width={146} height={46} rx={8} />
              <rect className="tour-tile" width={4} height={26} x={9} y={10} rx={2} data-family="sources" />
              <rect className="tour-tile" width={4} height={26} x={16} y={10} rx={2} data-family="lexical" />
              <Line x={30} y={12} w={[100, 88, 96][i]} />
              <Line className="tour-mark" x={28} y={18.500} w={[62, 74, 50][i]} h={11} style={move('sweep', 2000 + i * 200, 420)} />
              <Line x={30} y={21.500} w={[58, 70, 46][i]} />
              <Line x={30} y={31} w={[78, 60, 88][i]} />
            </At>
          </g>
        ))}
      </g>
      <text className="tour-text tour-strong tour-m" x={74} y={176} textAnchor="middle" style={move('fade', 500, 400)}>{t('labiia.tour.code.flood')}</text>
      <text className="tour-text tour-strong tour-m" x={190} y={176} textAnchor="middle" style={move('fade', 500, 400)}>{t('labiia.tour.code.solidarity')}</text>
    </Svg>
  )
}

function AnalysesScene() {
  const grid = [[3, 8, 1, 5, 2, 7], [6, 2, 9, 3, 7, 1], [1, 5, 4, 10, 2, 6], [8, 3, 2, 4, 9, 3]]
  const families = ['sources', 'coding', 'lexical', 'query']
  const totals = grid.map((row) => row.reduce((a, b) => a + b, 0))
  return (
    <Svg>
      <At x={30} y={18} style={move('in', 0, 520, from(0, 12))}><Paper w={234} h={164} r={9} /></At>
      {grid.map((row, r) => (
        <g key={r} data-family={families[r]}>
          <At x={44} y={39 + r * 36} style={move('pop', 200 + r * 90, 380)}><rect className="tour-tile" width={12} height={12} rx={4} /></At>
          <line className="tour-rule tour-m" x1={68} x2={252} y1={63 + r * 36} y2={63 + r * 36} style={move('fade', 200, 400)} />
          {row.map((v, c) => (
            <g key={c} transform={`translate(${84 + c * 31} ${45 + r * 36})`}>
              <circle className="tour-bubble tour-m" r={3 + v * 1.12} style={move('pop', 420 + (r + c) * 95, 460)} />
            </g>
          ))}
          <g transform={`translate(284 ${36 + r * 36})`}>
            <rect className="tour-track" width={106} height={18} rx={5} />
            <rect className="tour-tile tour-m-start" width={totals[r] * 3.3} height={18} rx={5} style={move('sweep', 1350 + r * 130, 800)} />
          </g>
        </g>
      ))}
      {/* Two codes that come together in the same texts. */}
      <path className="tour-thread tour-thread-strong tour-m" data-family="query" pathLength={1} d="M115 45C128 78 122 116 115 153" style={move('draw', 2300, 700)} />
      <path className="tour-thread tour-thread-strong tour-m" data-family="query" pathLength={1} d="M239 45C252 78 246 116 208 153" style={move('draw', 2500, 700)} />
    </Svg>
  )
}

const TILE = { w: 92, h: 106 }

/** One small sheet of the gallery, with its analysis drawn on it and named below. */
function Sheet({ i, name, children }: { i: number; name: string; children: ReactNode }) {
  return (
    <At x={14 + (i % 4) * (TILE.w + 8)} y={40 + Math.floor(i / 4) * (TILE.h + 8)} style={move('in', i * 90, 520, from(0, 14, { '--s': 0.94 }))}>
      <rect className="tour-paper tour-raised" width={TILE.w} height={TILE.h} rx={8} />
      {children}
      <text className="tour-text tour-strong" x={TILE.w / 2} y={98} textAnchor="middle" fontSize={11.5}>{name}</text>
    </At>
  )
}

/** A slice of a circle around the origin, from one turn to another (0 to 1). */
const slice = (r: number, a: number, b: number): string => {
  const p = (t: number): string => `${(Math.sin(t * 2 * Math.PI) * r).toFixed(2)},${(-Math.cos(t * 2 * Math.PI) * r).toFixed(2)}`
  return `M0,0L${p(a)}A${r},${r} 0 0 1 ${p(b)}Z`
}

/** A dense network in three communities: each point is tied to its community's centre and to the next point. */
const WEB = (() => {
  const centres = [['sources', 28, 28, 10], ['lexical', 64, 32, 9], ['coding', 45, 62, 9]] as const
  const nodes = centres.flatMap(([family, cx, cy, n], c) => Array.from({ length: n }, (_, k) => {
    const turn = k * 2.4 + c
    const far = k === 0 ? 0 : 7 + ((k * 5) % 11)
    return { family, k, n, x: cx + Math.cos(turn) * far, y: cy + Math.sin(turn) * far * 0.9, r: k === 0 ? 4.6 : 1.5 + ((k * 7) % 5) * 0.32 }
  }))
  const first = (family: string) => nodes.findIndex((p) => p.family === family)
  const ties = nodes.flatMap((p, i) => (p.k === 0 ? [] : [[i - p.k, i], [i, p.k + 1 < p.n ? i + 1 : i - p.k + 1]]))
  return { nodes, ties, between: [[first('sources'), first('lexical')], [first('lexical'), first('coding')], [first('coding'), first('sources')], [3, 13], [6, 22], [16, 24]] }
})()

/** Eight of the lexical analyses side by side, each drawn in small the way its result looks. */
function LexicalScene() {
  const { t } = useTranslation()
  const word = (id: string): string => t(`labiia.tour.word.${id}`)
  const name = (id: string): string => t(`labiia.tour.lexical.sheet.${id}`)
  const start = (i: number): number => 260 + i * 110
  return (
    <svg className="tour-svg" viewBox="0 0 420 270" aria-hidden>
      <text className="tour-muted" x={15} y={26} fontSize={12}>{t('labiia.tour.lexical.sample')}</text>

      <Sheet i={0} name={name('cloud')}>
        {([['water', 'sources', 46, 47, 22], ['house', 'coding', 28, 26, 14], ['fear', 'query', 67, 28, 12], ['rain', 'lexical', 27, 65, 11.5], ['street', 'coding', 70, 63, 11.5], ['night', 'analysis', 48, 78, 9.5], ['mud', 'lexical', 50, 13, 9]] as const).map(([id, f, x, y, size], k) => (
          <At key={id} x={x} y={y} data-family={f} style={move('pop', start(0) + k * 80, 460)}>
            <text className="tour-cloud" textAnchor="middle" fontSize={size}>{word(id)}</text>
          </At>
        ))}
      </Sheet>

      <Sheet i={1} name={name('tree')}>
        {([['street', 16, 3.6], ['mud', 34, 2.2], ['night', 52, 2.8], ['help', 70, 1.6]] as const).map(([id, y, w], k) => (
          <g key={id} data-family="sources">
            <path className="tour-edge tour-m" pathLength={1} strokeWidth={w} style={{ ...move('draw', start(1) + 120 + k * 90, 460), strokeWidth: w }} d={`M38,43C48,43 45,${y} 56,${y}`} />
            <text className="tour-text tour-m" x={59} y={y + 3.5} fontSize={10} style={move('fade', start(1) + 420 + k * 90, 320)}>{word(id)}</text>
          </g>
        ))}
        <text className="tour-text tour-strong tour-m" x={35} y={47} fontSize={11.5} textAnchor="end" style={move('pop', start(1), 420)}>{word('house')}</text>
      </Sheet>

      <Sheet i={2} name={name('pairs')}>
        {([['rain', 'mud', 20], ['house', 'street', 44], ['fear', 'night', 68]] as const).map(([a, b, y], k) => (
          <g key={a} data-family={(['sources', 'lexical', 'query'] as const)[k]}>
            <rect className="tour-set tour-m" x={5} y={y - 9} width={82} height={18} rx={9} style={move('pop', start(2) + k * 150, 440)} />
            <text className="tour-text tour-m" x={26} y={y + 3.5} fontSize={10} textAnchor="middle" style={move('fade', start(2) + 160 + k * 150, 300)}>{word(a)}</text>
            <path className="tour-arrow tour-m" d={`M48,${y}H56M53,${y - 3}L56,${y}L53,${y + 3}`} style={move('fade', start(2) + 300 + k * 150, 300)} />
            <text className="tour-text tour-m" x={71} y={y + 3.5} fontSize={10} textAnchor="middle" style={move('fade', start(2) + 380 + k * 150, 300)}>{word(b)}</text>
          </g>
        ))}
      </Sheet>

      <Sheet i={3} name={name('classes')}>
        <path className="tour-stroke tour-thin tour-m" pathLength={1} d="M46,8V15M25,15H67M25,15V24M67,15V24M15,24H35M57,24H77M15,24V32M35,24V32M57,24V32M77,24V32" style={move('fade', start(3), 500)} />
        {(['sources', 'lexical', 'coding', 'query'] as const).map((f, k) => (
          <g key={f} data-family={f}>
            <rect className="tour-tile tour-m" x={7 + k * 20.6} y={33} width={16} height={9} rx={2.5} style={move('pop', start(3) + 320 + k * 90, 380)} />
            {[13, 16, 10, 14, 8].map((w, row) => <Line key={row} className="tour-mark" x={7 + k * 20.6} y={47 + row * 7} w={[w, 16, w - 1, 12, w][(row + k) % 5]} h={4} style={move('sweep', start(3) + 460 + k * 90 + row * 50, 300)} />)}
          </g>
        ))}
      </Sheet>

      <Sheet i={4} name={name('network')}>
        {WEB.ties.map(([a, b], k) => <line key={k} data-family={WEB.nodes[a].family} className="tour-web tour-m" x1={WEB.nodes[a].x} y1={WEB.nodes[a].y} x2={WEB.nodes[b].x} y2={WEB.nodes[b].y} style={move('fade', start(4) + 200 + k * 14, 320)} />)}
        {WEB.between.map(([a, b], k) => <line key={k} className="tour-web is-between tour-m" x1={WEB.nodes[a].x} y1={WEB.nodes[a].y} x2={WEB.nodes[b].x} y2={WEB.nodes[b].y} style={move('fade', start(4) + 700 + k * 60, 320)} />)}
        {WEB.nodes.map((p, k) => <circle key={k} data-family={p.family} className="tour-node tour-m" cx={p.x} cy={p.y} r={p.r} style={move('pop', start(4) + k * 24, 360)} />)}
      </Sheet>

      <Sheet i={5} name={name('themes')}>
        <path className="tour-axis tour-m" d="M46,8V80M8,44H84" style={move('fade', start(5), 400)} />
        {([['sources', 63, 26, 13], ['coding', 27, 27, 8], ['lexical', 66, 62, 9.5], ['query', 26, 61, 11], ['analysis', 43, 45, 5]] as const).map(([f, x, y, r], k) => (
          <circle key={f} data-family={f} className="tour-bubble tour-m" cx={x} cy={y} r={r} style={move('pop', start(5) + 200 + k * 110, 480)} />
        ))}
      </Sheet>

      <Sheet i={6} name={name('emotions')}>
        <g transform="translate(46 45)">
          {[35, 24].map((r) => <circle key={r} className="tour-axis" r={r} fill="none" />)}
          {([['sources', 33], ['lexical', 22], ['analysis', 27], ['query', 35], ['affect', 18], ['coding', 30], ['reports', 21], ['structure', 26]] as const).map(([f, r], k) => (
            <g key={f} className="tour-petal" data-family={f} style={move('pop', start(6) + k * 80, 460)}><path className="tour-bubble" d={slice(r, k / 8 + 0.006, (k + 1) / 8 - 0.006)} /></g>
          ))}
        </g>
      </Sheet>

      <Sheet i={7} name={name('dictionary')}>
        {([['house', 'coding', 74], ['help', 'lexical', 52], ['fear', 'query', 38]] as const).map(([id, f, w], k) => (
          <g key={id} data-family={f}>
            <text className="tour-text" x={9} y={17 + k * 25} fontSize={10}>{word(id)}</text>
            <text className="tour-muted tour-m" x={83} y={17 + k * 25} fontSize={10} textAnchor="end" style={move('fade', start(7) + 420 + k * 130, 300)}>{formatNumber(w * 2 + 3)}</text>
            <rect className="tour-track" x={9} y={21.5 + k * 25} width={74} height={6} rx={3} />
            <Line className="tour-tile" x={9} y={21.5 + k * 25} w={w} h={6} style={move('sweep', start(7) + 100 + k * 130, 620)} />
          </g>
        ))}
      </Sheet>
    </svg>
  )
}

function AiScene() {
  const { t } = useTranslation()
  const codes = PASSAGE_CODES
  return (
    <Svg>
      <g data-family="query">
        <At x={34} y={76} style={move('pop', 0, 560)}><Tile icon={faSparkles} size={48} /></At>
        {codes.map((id, i) => (
          <g key={id}>
            <g className="tour-m" style={i === 1 ? move('out', 3050, 420) : undefined}>
              <path className="tour-thread tour-m" pathLength={1} d={`M82 100C108 100 98 ${43 + i * 57} 124 ${43 + i * 57}`} style={move('draw', 300 + i * 140, 520)} />
            </g>
            <g className="tour-m" style={i === 1 ? move('out', 3050, 620, from(0, 26, { '--r': '3deg' })) : undefined}>
              <At x={124} y={19 + i * 57} style={move('in', 520 + i * 140, 560, from(-30, 0, { '--s': 0.92 }))}>
                <rect className={i === 2 ? 'tour-paper tour-dashed' : 'tour-paper tour-raised'} width={262} height={48} rx={9} />
                <rect className="tour-tile" data-family={PASSAGE_FAMILIES[i]} x={14} y={12} width={12} height={12} rx={4} />
                <text className="tour-text tour-strong" x={34} y={22.500}>{t(`labiia.tour.code.${id}`)}</text>
                <Line x={34} y={32} w={[128, 106, 118][i]} />
                <g transform="translate(212 24)"><circle className="tour-choice" r={12} /><Glyph icon={faCheck} x={-6} y={-6} size={12} className="tour-glyph-quiet" /></g>
                <g transform="translate(240 24)"><circle className="tour-choice" r={12} /><Glyph icon={faXmark} x={-6} y={-6} size={12} className="tour-glyph-quiet" /></g>
                {i === 0 && <g transform="translate(212 24)"><g className="tour-m" style={move('pop', 1950, 420)}><Tick r={12} /></g></g>}
                {i === 1 && <g transform="translate(240 24)"><g className="tour-m" style={move('pop', 2850, 420)}><circle className="tour-refuse" r={12} /><path d="M-4 -4L4 4M4 -4L-4 4" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" /></g></g>}
              </At>
            </g>
          </g>
        ))}
        <g className="tour-m" style={move('out', 3300, 400, from(20, 30))}>
          <At x={366} y={102} style={move('via', 1400, 1400, from(-28, -57))}><Cursor /></At>
        </g>
      </g>
    </Svg>
  )
}

// ─── Conclude ──────────────────────────────────────────────────────────────

function TeamScene() {
  const { t } = useTranslation()
  const spans: [number, number, string][] = [[0, 74, 'sources'], [92, 60, 'coding'], [170, 46, 'lexical']]
  const c = 2 * Math.PI * 34
  return (
    <Svg>
      {[0, 1].map((who) => (
        <g key={who}>
          <At x={22} y={34 + who * 92} data-family={who ? 'keywords' : 'structure'} style={move('in', who * 120, 520, from(0, who ? 20 : -20))}>
            <rect className="tour-paper tour-raised" width={262} height={48} rx={9} />
            <circle className="tour-node" cx={24} cy={24} r={13} />
            <Glyph icon={faUser} x={16} y={16} size={16} color="#fff" />
            <Line x={46} y={14} w={204} h={5} />
            <Line x={46} y={30} w={204} h={5} />
          </At>
          {spans.map(([x, w, f], i) => {
            const off = who && i === 1
            return (
              <g key={f} data-family={f} transform={`translate(${66 + x} ${44 + who * 92})`}>
                <rect className="tour-mark tour-m-start" x={off ? 6 : 0} width={off ? 34 : w} height={11} rx={5.500} style={move('sweep', 600 + i * 220 + who * 90, 460)} />
                <rect className="tour-mark tour-m-start" y={off ? 16 : 0} width={off ? w : 0} height={11} rx={5.500} style={move('sweep', 700 + i * 220, 460)} />
              </g>
            )
          })}
        </g>
      ))}
      {spans.map(([x, w, f], i) => (
        <path key={f} data-family={f} className={`tour-m ${i === 1 ? 'tour-bridge' : 'tour-thread'}`} pathLength={i === 1 ? undefined : 1} d={`M${66 + x + w / 2} 83V125`} style={move(i === 1 ? 'fade' : 'draw', 1500 + i * 180, 420)} />
      ))}
      <At x={346} y={82} style={move('in', 900, 600, from(16, 0))}>
        <circle className="tour-track-ring" r={34} />
        <circle className="tour-ring-value tour-dial" data-family="reports" r={34} strokeDasharray={c} style={{ '--c': c, '--v': c * (1 - 0.82), animation: 'tour-dial 1300ms var(--tour-ease) 1700ms both' } as CSSProperties} transform="rotate(-90)" />
        <text className="tour-text tour-strong" y={5.500} textAnchor="middle" fontSize={16}>{formatPercent(82, 0)}</text>
      </At>
      <text className="tour-text tour-muted tour-m" x={346} y={142} textAnchor="middle" style={move('fade', 1900, 500)}>{t('labiia.tour.scene.agreement')}</text>
    </Svg>
  )
}

/** In HTML, for the light and dark halves are cut with clip-path. */
function ViewScene() {
  const half = (look: 'light' | 'dark') => (
    <div className={`tour-look tour-look-${look}`}>
      <div className="tour-look-bar">{['#0F6CBD', '#C25E00', '#7A3FD6', '#0F7B6C'].map((c) => <i key={c} style={{ background: c }} />)}</div>
      <div className="tour-look-side"><b /><b /><b /></div>
      <div className="tour-look-page"><span className="tour-look-aa">{/* i18n-ignore: a sample of the letters */}Aa</span><b /><b /><b /></div>
    </div>
  )
  return <div className="tour-looks" aria-hidden>{half('light')}{half('dark')}</div>
}

function HelpScene() {
  // A question mark drawn as the word network draws: points joined by curves.
  const points: [number, number, string][] = [[158, 66, 'sources'], [182, 34, 'sources'], [222, 28, 'coding'], [254, 54, 'coding'], [244, 90, 'query'], [214, 112, 'lexical'], [210, 142, 'lexical']]
  const d = 'M158 66C160 48 168 38 182 34C196 28 208 26 222 28C240 32 252 40 254 54C256 70 252 80 244 90C234 100 220 102 214 112C210 120 210 132 210 142'
  return (
    <Svg>
      <At x={42} y={56} style={move('in', 900, 620, from(-20, 10, { '--r': '-8deg' }))}><g data-family="neutral"><Tile icon={faBook} size={56} /></g></At>
      <At x={322} y={56} style={move('in', 1050, 620, from(20, 10, { '--r': '8deg' }))}><g data-family="neutral"><Tile icon={faBookOpenText} size={56} /></g></At>
      <path className="tour-bridge tour-m" d="M98 84C122 84 130 72 150 68M266 84C286 92 300 88 322 84" style={move('fade', 1500, 500)} />
      <path className="tour-stroke tour-m" data-family="sources" pathLength={1} d={d} style={move('draw', 200, 1300)} />
      {points.map(([x, y, f], i) => (
        <At key={i} x={x} y={y} data-family={f} style={move('pop', 200 + i * 190, 420)}><circle className="tour-node" r={i === 3 ? 11 : 8} /></At>
      ))}
      <At x={210} y={174} data-family="affect" style={move('pop', 1650, 620)}><circle className="tour-node" r={11} /></At>
    </Svg>
  )
}

export const SCENES: Record<StopId, () => JSX.Element> = {
  window: WindowScene, project: ProjectScene, sources: SourcesScene, documents: DocumentsScene,
  coding: CodingScene, codes: CodesScene, notes: NotesScene,
  query: QueryScene, analyses: AnalysesScene, lexical: LexicalScene, ai: AiScene,
  team: TeamScene, view: ViewScene, help: HelpScene
}
