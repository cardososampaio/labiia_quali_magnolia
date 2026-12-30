/**
 * Bringing a page upright, for the readers and for the check beside the text:
 * both see the same picture, so a marked word is where it was read.
 */
import type { PageTurn } from './protocol'

export const isTurned = (turn: PageTurn | undefined): turn is PageTurn => !!turn && (turn.quarters % 4 !== 0 || turn.degrees !== 0)

/** The size of a page once turned, with room for its corners. */
export function turnedSize(width: number, height: number, { quarters, degrees }: PageTurn): { width: number; height: number } {
  const [w, h] = quarters % 2 ? [height, width] : [width, height]
  const angle = (Math.abs(degrees) * Math.PI) / 180
  return {
    width: Math.round(w * Math.cos(angle) + h * Math.sin(angle)),
    height: Math.round(h * Math.cos(angle) + w * Math.sin(angle))
  }
}

/** The page turned clockwise by quarters and then by degrees. The drawing given is emptied. */
export function turnCanvas(canvas: HTMLCanvasElement, turn: PageTurn | undefined): HTMLCanvasElement {
  if (!isTurned(turn)) return canvas
  const out = document.createElement('canvas')
  const size = turnedSize(canvas.width, canvas.height, turn)
  out.width = size.width
  out.height = size.height
  const context = out.getContext('2d')
  if (!context) throw new Error('ocr-memory')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, out.width, out.height)
  context.translate(out.width / 2, out.height / 2)
  context.rotate(((turn.quarters * 90 + turn.degrees) * Math.PI) / 180)
  context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
  canvas.width = 0
  return out
}
