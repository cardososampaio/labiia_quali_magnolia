/**
 * Where each letter of a PDF page is drawn. The page's text only says where
 * each piece of a line starts and how long it is, and letters have different
 * widths in every font: to paint exactly over a name, the places are taken
 * from the drawing instructions themselves, the way pdf.js follows them.
 */

type Matrix = number[]

export interface Glyph {
  text: string
  /** Where it starts and ends on its baseline, in pixels. */
  x: number
  y: number
  endX: number
  endY: number
  /** Written in no ink, as the text under a scanned page: its place is only
   *  close to the words seen. */
  invisible: boolean
}

export interface OperatorList { fnArray: number[]; argsArray: any[] }

const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]
]
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
/** Text rendering mode 3 draws nothing; 7 only clips. */
const INVISIBLE_MODES = new Set([3, 7])

interface State {
  ctm: Matrix
  matrix: Matrix
  x: number
  y: number
  lineX: number
  lineY: number
  size: number
  direction: number
  /** Text units per unit of a glyph's width. */
  unit: number
  vertical: boolean
  charSpacing: number
  wordSpacing: number
  scale: number
  leading: number
  rise: number
  mode: number
}

/**
 * The glyphs of a page's operator list, in the order drawn. `ops` is pdf.js's
 * OPS, `font` gives a font by its reference and `initial` is the page's
 * viewport transform. Vertical writing is left out: its pieces of text are
 * then covered whole.
 */
export function pageGlyphs(
  list: OperatorList,
  ops: Record<string, number>,
  font: (name: string) => { fontMatrix?: number[]; vertical?: boolean } | undefined,
  initial: Matrix
): Glyph[] {
  let s: State = {
    ctm: initial, matrix: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0, size: 0, direction: 1, unit: 0.001,
    vertical: false, charSpacing: 0, wordSpacing: 0, scale: 1, leading: 0, rise: 0, mode: 0
  }
  const saved: State[] = []
  const out: Glyph[] = []

  const move = (x: number, y: number): void => {
    s.x = s.lineX += x
    s.y = s.lineY += y
  }
  const setFont = (name: string, size: number): void => {
    const found = font(name)
    s.unit = found?.fontMatrix?.[0] ?? 0.001
    s.vertical = !!found?.vertical
    s.direction = size < 0 ? -1 : 1
    s.size = Math.abs(size)
  }
  const show = (glyphs: any[]): void => {
    if (s.size === 0 || s.vertical) return
    const at = multiply(multiply(s.ctm, s.matrix), [1, 0, 0, 1, s.x, s.y + s.rise])
    const stretch = s.scale * s.direction
    let x = 0
    for (const glyph of glyphs) {
      if (typeof glyph === 'number') {
        x -= (glyph * s.size) / 1000
        continue
      }
      const width = (glyph.width ?? 0) * s.size * s.unit
      const [startX, startY] = apply(at, x * stretch, 0)
      const [endX, endY] = apply(at, (x + width) * stretch, 0)
      out.push({ text: glyph.unicode ?? '', x: startX, y: startY, endX, endY, invisible: INVISIBLE_MODES.has(s.mode) })
      x += width + ((glyph.isSpace ? s.wordSpacing : 0) + s.charSpacing) * s.direction
    }
    s.x += x * stretch
  }

  for (let i = 0; i < list.fnArray.length; i++) {
    const args = list.argsArray[i]
    switch (list.fnArray[i]) {
      case ops.save: saved.push({ ...s }); break
      case ops.restore: s = saved.pop() ?? s; break
      case ops.transform: s.ctm = multiply(s.ctm, args as Matrix); break
      case ops.paintFormXObjectBegin:
        saved.push({ ...s })
        if (args?.[0]) s.ctm = multiply(s.ctm, args[0] as Matrix)
        break
      case ops.paintFormXObjectEnd: s = saved.pop() ?? s; break
      case ops.setGState:
        for (const [key, value] of args[0]) if (key === 'Font') setFont(value[0], value[1])
        break
      case ops.beginText:
        s.matrix = IDENTITY
        s.x = s.y = s.lineX = s.lineY = 0
        break
      case ops.setTextMatrix:
        s.matrix = (args.length === 6 ? [...args] : [...args[0]]) as Matrix
        s.x = s.y = s.lineX = s.lineY = 0
        break
      case ops.setFont: setFont(args[0], args[1]); break
      case ops.setCharSpacing: s.charSpacing = args[0]; break
      case ops.setWordSpacing: s.wordSpacing = args[0]; break
      case ops.setHScale: s.scale = args[0] / 100; break
      case ops.setLeading: s.leading = -args[0]; break
      case ops.setTextRise: s.rise = args[0]; break
      case ops.setTextRenderingMode: s.mode = args[0]; break
      case ops.moveText: move(args[0], args[1]); break
      case ops.setLeadingMoveText:
        s.leading = args[1]
        move(args[0], args[1])
        break
      case ops.nextLine: move(0, s.leading); break
      case ops.showText:
      case ops.showSpacedText: show(args[0]); break
      case ops.nextLineShowText:
        move(0, s.leading)
        show(args[0])
        break
      case ops.nextLineSetSpacingShowText:
        s.wordSpacing = args[0]
        s.charSpacing = args[1]
        move(0, s.leading)
        show(args[2])
        break
    }
  }
  return out
}
