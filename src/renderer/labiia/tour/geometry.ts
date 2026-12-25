/**
 * Where the tour's light, card and thread go. Pure sums over rectangles, so
 * the rules hold in any window size: the card never leaves the window, and it
 * never covers what it explains unless there is no room anywhere else.
 */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }
export type Side = 'right' | 'left' | 'bottom' | 'top'
export type Placement = Side | 'inside' | 'centre'

/** Room kept between the card and the window's edges. */
export const MARGIN = 16
/** Room between the light and the card, where the thread is seen; the smaller one is for tight windows. */
export const GAP = 54
const TIGHT_GAP = 18

export const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(v, Math.max(min, max)))

export function union(rects: Rect[]): Rect | null {
  const seen = rects.filter((r) => r.w > 0 && r.h > 0)
  if (!seen.length) return null
  const x = Math.min(...seen.map((r) => r.x))
  const y = Math.min(...seen.map((r) => r.y))
  return { x, y, w: Math.max(...seen.map((r) => r.x + r.w)) - x, h: Math.max(...seen.map((r) => r.y + r.h)) - y }
}

/** `r` with `pad` around it, cut to the window (a hair inside, so its outline is whole). */
export function padded(r: Rect, pad: number, view: Size): Rect {
  const x = clamp(r.x - pad, 3, view.w - 3)
  const y = clamp(r.y - pad, 3, view.h - 3)
  return { x, y, w: clamp(r.x + r.w + pad, x, view.w - 3) - x, h: clamp(r.y + r.h + pad, y, view.h - 3) - y }
}

export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

function beside(side: Side, a: Rect, card: Size, view: Size, gap: number): Rect | null {
  const midX = a.x + a.w / 2
  const midY = a.y + a.h / 2
  // A little towards the middle of the window, so the thread curves instead of falling straight.
  const leanX = clamp((view.w / 2 - midX) * 0.35, -120, 120)
  const leanY = clamp((view.h / 2 - midY) * 0.35, -80, 80)
  const x = side === 'right' ? a.x + a.w + gap : side === 'left' ? a.x - gap - card.w : clamp(midX + leanX - card.w / 2, MARGIN, view.w - MARGIN - card.w)
  const y = side === 'bottom' ? a.y + a.h + gap : side === 'top' ? a.y - gap - card.h : clamp(midY + leanY - card.h / 2, MARGIN, view.h - MARGIN - card.h)
  const fits = x >= MARGIN && y >= MARGIN && x + card.w <= view.w - MARGIN && y + card.h <= view.h - MARGIN
  return fits ? { x, y, ...card } : null
}

/** The card's place for a light on `anchor`, and the side it ended on. */
export function placeCard(anchor: Rect | null, card: Size, view: Size, wish: Placement): Rect & { side: Placement } {
  const centred = { x: Math.max(0, (view.w - card.w) / 2), y: Math.max(0, (view.h - card.h) / 2), ...card }
  if (!anchor || wish === 'centre') return { ...centred, side: 'centre' }
  if (wish !== 'inside') {
    const sides = [wish, ...(['bottom', 'right', 'left', 'top'] as Side[]).filter((s) => s !== wish)]
    for (const gap of [GAP, TIGHT_GAP]) {
      for (const side of sides) {
        const place = beside(side, anchor, card, view, gap)
        if (place) return { ...place, side }
      }
    }
  }
  // Over the light, in its far corner: a text starts at the opposite one.
  return {
    x: clamp(anchor.x + anchor.w - card.w - 28, Math.min(MARGIN, centred.x), view.w - MARGIN - card.w),
    y: clamp(anchor.y + anchor.h - card.h - 28, Math.min(MARGIN, centred.y), view.h - MARGIN - card.h),
    ...card,
    side: 'inside'
  }
}

const n = (v: number): string => v.toFixed(1)

/** The thread from the light to the card: a gentle S, like the edges of the word network. */
export function thread(a: Rect, card: Rect, side: Placement): { d: string; from: [number, number]; to: [number, number] } | null {
  if (side === 'inside' || side === 'centre') return null
  const upright = side === 'bottom' || side === 'top'
  const from: [number, number] = upright
    ? [clamp(card.x + card.w * 0.5, a.x + Math.min(24, a.w / 2), a.x + a.w - Math.min(24, a.w / 2)), side === 'bottom' ? a.y + a.h : a.y]
    : [side === 'right' ? a.x + a.w : a.x, clamp(card.y + card.h * 0.5, a.y + Math.min(24, a.h / 2), a.y + a.h - Math.min(24, a.h / 2))]
  // Off the card's middle, so even a card straight below its light gets a curve.
  const to: [number, number] = upright
    ? [clamp(from[0] + (from[0] > card.x + card.w / 2 ? -46 : 46), card.x + 28, card.x + card.w - 28), side === 'bottom' ? card.y : card.y + card.h]
    : [side === 'right' ? card.x : card.x + card.w, clamp(from[1] + (from[1] > card.y + card.h / 2 ? -46 : 46), card.y + 28, card.y + card.h - 28)]
  const [fx, fy] = from
  const [tx, ty] = to
  const d = upright
    ? `M${n(fx)},${n(fy)} C${n(fx)},${n(fy + (ty - fy) * 0.6)} ${n(tx)},${n(ty - (ty - fy) * 0.6)} ${n(tx)},${n(ty)}`
    : `M${n(fx)},${n(fy)} C${n(fx + (tx - fx) * 0.6)},${n(fy)} ${n(tx - (tx - fx) * 0.6)},${n(ty)} ${n(tx)},${n(ty)}`
  return { d, from, to }
}

/**
 * One step of a spring for a list of numbers, in place. Returns whether it is
 * still moving. Short sub-steps keep it stable when a frame comes late.
 */
export function spring(now: number[], speed: number[], goal: number[], seconds: number, stiffness = 150, damping = 23): boolean {
  let moving = false
  const steps = Math.max(1, Math.ceil(Math.min(seconds, 0.1) / 0.008))
  const dt = Math.min(seconds, 0.1) / steps
  for (let i = 0; i < goal.length; i++) {
    for (let s = 0; s < steps; s++) {
      speed[i] += ((goal[i] - now[i]) * stiffness - speed[i] * damping) * dt
      now[i] += speed[i] * dt
    }
    if (Math.abs(goal[i] - now[i]) < 0.15 && Math.abs(speed[i]) < 2) {
      now[i] = goal[i]
      speed[i] = 0
    } else moving = true
  }
  return moving
}
