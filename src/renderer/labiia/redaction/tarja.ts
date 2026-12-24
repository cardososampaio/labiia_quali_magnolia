/**
 * Where to paint black on a page or picture, in its pixels. The page is sent
 * out as a picture, so what is painted over is gone: nothing under it can be
 * selected or read back.
 */
import type { Glyph } from './pdf-glyphs'

export interface Box { x: number; y: number; w: number; h: number }

/** A piece of a page's text as drawn: its place in the text (code points) and on the page. */
export interface DrawnItem {
  start: number
  end: number
  str: string
  /** The item's matrix on the page, in pixels. */
  tx: number[]
  /** Its drawn width, in pixels. */
  width: number
  rtl: boolean
}

/** The upright rectangle around an item, with room for accents and tails. */
export function itemBox(item: Pick<DrawnItem, 'tx' | 'width'>): Box {
  const [a, b, c, d, x, y] = item.tx
  const size = Math.hypot(c, d) || Math.hypot(a, b)
  const along = Math.hypot(a, b) || 1
  const u = [a / along, b / along]
  const up = [c / (size || 1), d / (size || 1)]
  const corners = [-0.3 * size, 1.15 * size].flatMap((h) => [0, item.width].map((w) => [x + u[0] * w + up[0] * h, y + u[1] * w + up[1] * h]))
  const xs = corners.map((p) => p[0])
  const ys = corners.map((p) => p[1])
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
}

/**
 * What covers [from, to) of an item's text: exactly the letters drawn there,
 * found in the page's drawing instructions, with a margin. When they can't be
 * told apart (the letters drawn along the item don't spell its text), the
 * whole item is covered: more is covered, never less. Null when the stretch
 * has no letter.
 */
export function partBox(item: DrawnItem, from: number, to: number, glyphs: readonly Glyph[]): Box | null {
  const chars = Array.from(item.str)
  if (from <= 0 && to >= chars.length) return itemBox(item)
  const [a, b, c, d, x, y] = item.tx
  const along = Math.hypot(a, b) || 1
  const size = Math.hypot(c, d) || along
  const [ux, uy] = [a / along, b / along]
  const [vx, vy] = [c / size, d / size]
  const own = glyphs.filter((g) => {
    const mx = (g.x + g.endX) / 2 - x
    const my = (g.y + g.endY) / 2 - y
    const p = mx * ux + my * uy
    return p >= -0.1 * size && p <= item.width + 0.1 * size && Math.abs(my * ux - mx * uy) <= 0.25 * size
  })

  // Which glyph spells each letter of the item.
  const spelled: number[] = []
  let drawn = ''
  own.forEach((g, i) => {
    for (const letter of bare(g.text)) {
      drawn += letter
      spelled.push(i)
    }
  })
  let text = ''
  const at: number[] = []
  chars.forEach((ch, i) => {
    for (const letter of bare(ch)) {
      text += letter
      at.push(i)
    }
  })
  if (drawn !== text) return itemBox(item)

  const chosen = new Set(spelled.filter((_, k) => at[k]! >= from && at[k]! < to))
  if (chosen.size === 0) return null
  const corners: number[][] = []
  for (const i of chosen) {
    const g = own[i]!
    // Room for slanted letters and tails; the unseen text of a scanned page is
    // only close to the words in its picture.
    const [side, low, high] = g.invisible ? [1.5 * size, -0.5 * size, 1.35 * size] : [0.2 * size, -0.3 * size, 1.15 * size]
    for (const h of [low, high]) {
      corners.push([g.x - ux * side + vx * h, g.y - uy * side + vy * h])
      corners.push([g.endX + ux * side + vx * h, g.endY + uy * side + vy * h])
    }
  }
  const xs = corners.map((p) => p[0]!)
  const ys = corners.map((p) => p[1]!)
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
}

/** Letters as compared: ligatures apart, without spaces. */
const bare = (s: string): string[] => Array.from(s.normalize('NFKC').replace(/\s/gu, ''))

/** The boxes that cover the stretches of a page's text. `items` in text order. */
export function coverBoxes(items: readonly DrawnItem[], spans: readonly { start: number; end: number }[], glyphs: readonly Glyph[]): Box[] {
  const out: Box[] = []
  for (const span of spans) {
    let lo = 0
    let hi = items.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (items[mid].end <= span.start) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < items.length && items[i].start < span.end; i++) {
      const item = items[i]
      const box = partBox(item, Math.max(0, span.start - item.start), Math.min(item.end, span.end) - item.start, glyphs)
      if (box) out.push(box)
    }
  }
  return out
}

/** A marked area of a page or picture, with a margin, in pixels at `scale`. */
export function regionBox(region: { x: number; y: number; width: number; height: number }, scale: number): Box {
  const margin = 2
  return { x: region.x * scale - margin, y: region.y * scale - margin, w: region.width * scale + 2 * margin, h: region.height * scale + 2 * margin }
}

export function paint(ctx: CanvasRenderingContext2D, boxes: readonly Box[]): void {
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  ctx.fillStyle = '#000'
  for (const b of boxes) ctx.fillRect(b.x, b.y, b.w, b.h)
  ctx.restore()
}
