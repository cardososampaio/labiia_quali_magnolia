/**
 * The figure: a bar of new codes per document and a line of the total so far,
 * both numbers of codes, on one axis. The same drawing serves the screen (in
 * the theme's colours), the exported SVG and reports.
 */
import { SVG_FONT_FAMILY } from '../../utils/use-theme-svg-colors'
import type { NewCodesResult, NewCodesRow } from './model'

export const BAR_COLOR = '#6366f1'
export const TOTAL_COLOR = '#d97706'

export interface ChartColors {
  text: string
  muted: string
  grid: string
}

/** For files and reports, which are read on white. */
export const PRINT_COLORS: ChartColors = { text: '#1a1a1a', muted: '#666666', grid: '#d0d0d0' }

export interface ChartWords {
  newCodes: string
  total: string
  codes: string
  documents: string
  undated: string
  /** What the mark of one document says. */
  tooltip: (row: NewCodesRow) => string
}

const LEFT = 46
const TOP = 30
const PLOT = 220
const BOTTOM = 38

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A round step giving about five lines. */
function step(max: number): number {
  const rough = max / 5
  const power = 10 ** Math.floor(Math.log10(Math.max(1, rough)))
  return Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!)
}

export function buildNewCodesSvg(
  result: NewCodesResult,
  colors: ChartColors,
  words: ChartWords,
  background?: string
): string {
  const { rows } = result
  const slot = Math.max(4, Math.min(48, 720 / Math.max(1, rows.length)))
  const plotWidth = rows.length * slot
  const width = Math.max(420, Math.ceil(LEFT + plotWidth + 16))
  const height = TOP + PLOT + BOTTOM
  const tick = step(Math.max(1, result.codeCount))
  const max = Math.ceil(Math.max(1, result.codeCount) / tick) * tick
  const y = (v: number): number => TOP + PLOT - (v / max) * PLOT
  const x = (i: number): number => LEFT + i * slot + slot / 2
  const n = (v: number): string => v.toFixed(1)
  const text = (tx: number, ty: number, content: string, anchor = 'start', fill = colors.muted): string =>
    `<text x="${n(tx)}" y="${n(ty)}" text-anchor="${anchor}" fill="${fill}">${esc(content)}</text>`

  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(SVG_FONT_FAMILY)}" font-size="11">`
  ]
  if (background) out.push(`<rect width="${width}" height="${height}" fill="${background}"/>`)

  // Legend.
  out.push(`<rect x="${LEFT}" y="8" width="10" height="10" rx="2" fill="${BAR_COLOR}"/>`, text(LEFT + 15, 17, words.newCodes, 'start', colors.text))
  const second = LEFT + 15 + words.newCodes.length * 6 + 18
  out.push(`<line x1="${n(second)}" x2="${n(second + 16)}" y1="13" y2="13" stroke="${TOTAL_COLOR}" stroke-width="2"/>`, text(second + 21, 17, words.total, 'start', colors.text))

  for (let v = 0; v <= max; v += tick) {
    out.push(`<line x1="${LEFT}" x2="${n(width - 8)}" y1="${n(y(v))}" y2="${n(y(v))}" stroke="${colors.grid}" stroke-width="${v === 0 ? 1 : 0.5}"/>`)
    out.push(text(LEFT - 6, y(v) + 4, String(v), 'end'))
  }
  out.push(`<text transform="translate(12 ${TOP + PLOT / 2}) rotate(-90)" text-anchor="middle" fill="${colors.muted}">${esc(words.codes)}</text>`)

  const barWidth = Math.max(2, Math.min(24, slot - 2))
  const every = Math.max(1, Math.ceil(26 / slot))
  rows.forEach((row, i) => {
    const count = row.newCodes.length
    if (count) {
      const faded = row.firstCodedAt === null ? ' fill-opacity="0.45"' : ''
      out.push(`<rect x="${n(x(i) - barWidth / 2)}" y="${n(y(count))}" width="${n(barWidth)}" height="${n(y(0) - y(count))}" rx="${barWidth >= 8 ? 3 : 0}" fill="${BAR_COLOR}"${faded}/>`)
    }
    if (i % every === 0) out.push(text(x(i), TOP + PLOT + 14, String(row.position), 'middle'))
  })

  const firstUndated = rows.findIndex((r) => r.firstCodedAt === null)
  if (firstUndated >= 0) {
    const at = LEFT + firstUndated * slot
    out.push(`<line x1="${n(at)}" x2="${n(at)}" y1="${TOP}" y2="${TOP + PLOT}" stroke="${colors.muted}" stroke-dasharray="4 3"/>`)
    out.push(text(at + 4, TOP + 10, words.undated))
  }

  if (rows.length) {
    out.push(`<polyline fill="none" stroke="${TOTAL_COLOR}" stroke-width="2" stroke-linejoin="round" points="${rows.map((r, i) => `${n(x(i))},${n(y(r.total))}`).join(' ')}"/>`)
    if (slot >= 10) rows.forEach((r, i) => out.push(`<circle cx="${n(x(i))}" cy="${n(y(r.total))}" r="4" fill="${TOTAL_COLOR}"/>`))
  }
  out.push(text(LEFT + Math.max(plotWidth, 120) / 2, height - 6, words.documents, 'middle'))

  // Over everything, a target as tall as the plot for each document.
  rows.forEach((row, i) => {
    out.push(`<rect data-row="${i}" x="${n(LEFT + i * slot)}" y="${TOP}" width="${n(slot)}" height="${PLOT}" fill="transparent"><title>${esc(words.tooltip(row))}</title></rect>`)
  })
  out.push('</svg>')
  return out.join('')
}
