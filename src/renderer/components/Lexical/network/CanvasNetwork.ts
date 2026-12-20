import type Graph from 'graphology'
import type { EdgeDisplayData, NodeDisplayData } from 'sigma/types'
import type { EdgeAttrs, NodeAttrs } from './NetworkTextView'

type Point = { x: number; y: number }
type NodeReducer = (id: string, attrs: NodeAttrs) => Partial<NodeDisplayData>
type EdgeReducer = (id: string, attrs: EdgeAttrs) => Partial<EdgeDisplayData>

/** Draw the analysis itself without a GPU. Coordinates stay in the graph so
 * saved positions, layout, word details and exports use the same data. */
export class CanvasNetwork {
  private canvas = document.createElement('canvas')
  private observer = new ResizeObserver(() => this.fit())
  private frame = 0
  private center = { x: 0, y: 0 }
  private unit = 1
  private scale = 1
  private hits: (Point & { id: string; w: number; h: number })[] = []
  private node: NodeReducer = (_, attrs) => attrs
  private edge: EdgeReducer = (_, attrs) => attrs

  constructor(
    private graph: Graph<NodeAttrs, EdgeAttrs>,
    private box: HTMLElement,
    hover: (id: string | null) => void,
    select: (id: string | null) => void,
    private onZoom: (pct: number) => void,
    commit: () => void
  ) {
    const canvas = this.canvas
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none'
    box.appendChild(canvas)
    this.observer.observe(box)
    graph.on('eachNodeAttributesUpdated', this.refresh)
    graph.on('nodeAttributesUpdated', this.refresh)
    const hit = (e: PointerEvent) => this.hits.find((p) =>
      Math.abs(e.offsetX - p.x) <= p.w && Math.abs(e.offsetY - p.y) <= p.h)?.id ?? null
    let drag: { id: string | null; x: number; y: number; moved: boolean } | null = null
    canvas.onpointerdown = (e) => {
      if (e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      drag = { id: hit(e), x: e.offsetX, y: e.offsetY, moved: false }
    }
    canvas.onpointermove = (e) => {
      if (!drag) {
        const id = hit(e)
        canvas.style.cursor = id ? 'pointer' : 'grab'
        hover(id)
        return
      }
      const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 3) return
      drag.moved = true
      const p = drag.id ? this.graph.getNodeAttributes(drag.id) : this.center
      const k = this.unit * this.scale
      if (drag.id) this.graph.mergeNodeAttributes(drag.id, { x: p.x + dx / k, y: p.y - dy / k })
      else this.center = { x: p.x - dx / k, y: p.y + dy / k }
      drag.x = e.offsetX
      drag.y = e.offsetY
      this.refresh()
    }
    canvas.onpointerup = () => {
      if (!drag) return
      if (!drag.moved) select(drag.id)
      else if (drag.id) commit()
      drag = null
    }
    canvas.onpointercancel = () => { drag = null }
    canvas.onpointerleave = () => hover(null)
    canvas.onwheel = (e) => {
      e.preventDefault()
      this.zoom(this.scale * 100 * Math.exp(-e.deltaY * 0.002))
    }
  }

  fit(): number {
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity
    if (this.graph.order) {
      this.graph.forEachNode((_, { x, y }) => {
        left = Math.min(left, x); right = Math.max(right, x)
        bottom = Math.min(bottom, y); top = Math.max(top, y)
      })
      this.center = { x: (left + right) / 2, y: (bottom + top) / 2 }
      this.unit = Math.min(Math.max(1, this.box.clientWidth - 80) / (right - left || 1),
        Math.max(1, this.box.clientHeight - 80) / (top - bottom || 1))
    }
    this.zoom(100)
    return 1
  }

  zoom(pct: number): void {
    this.scale = Math.max(0.1, Math.min(20, pct / 100))
    this.onZoom(Math.round(this.scale * 100))
    this.refresh()
  }

  graphToViewport(p: Point): Point {
    const k = this.unit * this.scale
    return { x: this.box.clientWidth / 2 + (p.x - this.center.x) * k,
      y: this.box.clientHeight / 2 - (p.y - this.center.y) * k }
  }

  viewportToGraph(p: Point): Point {
    const k = this.unit * this.scale
    return { x: this.center.x + (p.x - this.box.clientWidth / 2) / k,
      y: this.center.y - (p.y - this.box.clientHeight / 2) / k }
  }

  getNodeDisplayData(id: string) { return this.graph.getNodeAttributes(id) }
  scaleSize(size: number) { return size * Math.sqrt(this.scale) }

  setReducers(node: NodeReducer, edge: EdgeReducer): void {
    this.node = node
    this.edge = edge
    this.refresh()
  }

  refresh = (): void => {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.draw(this.canvas, window.devicePixelRatio || 1)
    })
  }

  private draw(canvas: HTMLCanvasElement, ratio: number, background?: string): void {
    const { clientWidth: w, clientHeight: h } = this.box
    if (!w || !h) return
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
    const ctx = canvas.getContext('2d')!
    ctx.scale(ratio, ratio)
    if (background) {
      ctx.fillStyle = background
      ctx.fillRect(0, 0, w, h)
    }
    const points = new Map<string, Point>()
    this.graph.forEachNode((id, a) => points.set(id, this.graphToViewport(a)))
    this.graph.forEachEdge((id, a, s, t) => {
      if (this.edge(id, a).hidden) return
      const p = points.get(s)!, q = points.get(t)!
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.quadraticCurveTo((p.x + q.x) / 2 + (q.y - p.y) / 5, (p.y + q.y) / 2 - (q.x - p.x) / 5, q.x, q.y)
      ctx.lineWidth = this.scaleSize(a.size)
      ctx.strokeStyle = a.hex
      ctx.globalAlpha = a.alpha
      ctx.stroke()
    })
    ctx.globalAlpha = 1
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    this.hits = []
    const labels = this.graph.mapNodes((id, a) => ({ id, a, d: this.node(id, a) }))
    labels.sort((a, b) => (a.d.zIndex ?? 0) - (b.d.zIndex ?? 0) || a.a.labelSize - b.a.labelSize)
    for (const { id, a, d } of labels) {
      if (d.hidden || !d.label) continue
      const { x, y } = points.get(id)!
      const size = this.scaleSize(a.labelSize)
      ctx.font = (d.highlighted ? '700' : a.labelWeight) + ' ' + size + 'px "Segoe UI", Arial, sans-serif'
      const width = ctx.measureText(d.label).width
      if (d.highlighted) {
        ctx.fillStyle = getComputedStyle(this.box).backgroundColor
        ctx.fillRect(x - width / 2 - 2, y - size / 2, width + 4, size)
      }
      ctx.fillStyle = a.labelColor
      ctx.fillText(d.label, x, y)
      if (a.fixed) ctx.fillRect(x - width / 2, y + size / 2, width, 1)
      this.hits.push({ id, x, y, w: width / 2, h: size / 2 })
    }
    this.hits.reverse()
    canvas.dataset.words = String(this.hits.length)
  }

  png(background: string): string {
    const image = document.createElement('canvas')
    this.draw(image, 3, background)
    return image.toDataURL('image/png').split(',')[1]
  }

  kill(): void {
    this.observer.disconnect()
    cancelAnimationFrame(this.frame)
    this.graph.off('eachNodeAttributesUpdated', this.refresh)
    this.graph.off('nodeAttributesUpdated', this.refresh)
    this.canvas.remove()
  }
}
