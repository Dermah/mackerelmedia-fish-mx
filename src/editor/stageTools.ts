import { bounds, contains, lineCmds, ovalCmds, pencilCmds, rectCmds, rectFrom, snapAngle, snapSquare, translate } from '../core/geom'
import { getPaths, newId, type Cmd, type Path, type Point } from '../core/model'
import { path2d } from '../core/render'
import {
  basePaths, coarse, commit, doc, dragOffset, editPaths, fillColor, layers, loc, marquee, paths, revert, selection, setLoc, strokeColor, strokeWidth, view, zoomAt,
} from './state'

export type ToolEvent = { pt: Point; screen: Point; shift: boolean; alt: boolean; ctrl: boolean }
export type StageTool = {
  down?(e: ToolEvent): void
  move?(e: ToolEvent): void
  up?(e: ToolEvent): void
  cancel?(): void
}

let start: ToolEvent
const dragged = (e: ToolEvent) => Math.hypot(e.screen.x - start.screen.x, e.screen.y - start.screen.y) > 3
const stroke = () => (strokeColor.value ? { color: strokeColor.value, width: strokeWidth.value } : undefined)

const hand: StageTool = {
  down: (e) => (start = e),
  move(e) {
    const v = view.value
    view.value = { ...v, x: v.x + e.screen.x - start.screen.x, y: v.y + e.screen.y - start.screen.y }
    start = e
  },
}

const zoom: StageTool = { up: (e) => zoomAt(e.alt ? 0.5 : 2, e.screen) }

/** Drag-out tools. A filled shape makes two paths, fill and outline, that select separately. */
function dragTool(make: (a: Point, b: Point) => Cmd[], snap: (a: Point, b: Point) => Point, filled: boolean): StageTool {
  const preview = (e: ToolEvent) => {
    const cmds = make(start.pt, e.shift ? snap(start.pt, e.pt) : e.pt)
    const made: Path[] = []
    if (filled && fillColor.value) made.push({ id: newId(), cmds, fill: fillColor.value })
    if (stroke()) made.push({ id: newId(), cmds, stroke: stroke() })
    editPaths([...basePaths.value, ...made])
  }
  return {
    down: (e) => (start = e),
    move: preview,
    up(e) {
      if (!dragged(e)) return revert()
      preview(e)
      commit(doc.value)
    },
  }
}

let pts: Point[] = []
const pencil: StageTool = {
  down: (e) => (pts = [e.pt]),
  move(e) {
    pts.push(e.pt)
    if (stroke()) editPaths([...basePaths.value, { id: 'draft', cmds: pts.map((p, i) => [i ? 'L' : 'M', p.x, p.y] as Cmd), stroke: stroke() }])
  },
  up() {
    if (!stroke()) return
    editPaths([...basePaths.value, { id: newId(), cmds: pencilCmds(pts, 1.5 / view.value.zoom), stroke: stroke() }], true)
  },
}

// Hit testing uses the canvas's own point-in-path on a scratch context, in document coordinates.
const scratch = document.createElement('canvas').getContext('2d')!
function hit(pt: Point, among: Path[] = paths.value): Path | undefined {
  const reach = ((coarse ? 14 : 4) * 2) / view.value.zoom
  for (const p of [...among].reverse()) {
    const p2 = path2d(p.cmds)
    if (p.stroke) {
      scratch.lineWidth = Math.max(p.stroke.width, reach)
      if (scratch.isPointInStroke(p2, pt.x, pt.y)) return p
    }
    if (p.fill && scratch.isPointInPath(p2, pt.x, pt.y, 'evenodd')) return p
  }
}

/** Arrow tool: clicking artwork on another unlocked layer makes that layer current, as in Flash. */
export function pickLayer(pt: Point) {
  const at = layers.value.findIndex((l, i) => l.visible && !l.locked && hit(pt, getPaths(doc.value, { ...loc.value, layer: i })))
  if (at >= 0) setLoc({ layer: at })
}

let mode: 'move' | 'marquee' | null = null
let lastClick = { id: '', t: 0 }
const arrow: StageTool = {
  down(e) {
    start = e
    const p = hit(e.pt)
    if (!p) {
      if (!e.shift) selection.value = new Set()
      mode = 'marquee'
      return
    }
    const now = performance.now()
    const double = lastClick.id === p.id && now - lastClick.t < 400
    lastClick = { id: p.id, t: now }
    let sel = new Set(selection.value)
    if (e.shift) sel.has(p.id) ? sel.delete(p.id) : sel.add(p.id)
    else if (!sel.has(p.id)) sel = new Set([p.id])
    if (double) {
      // shortcut: "connected" means the outline/fill drawn with identical geometry; real connectivity arrives with merge drawing (v0.6).
      const same = JSON.stringify(p.cmds)
      for (const q of paths.value) if (JSON.stringify(q.cmds) === same) sel.add(q.id)
    }
    selection.value = sel
    mode = sel.has(p.id) ? 'move' : null
  },
  move(e) {
    if (mode === 'marquee') marquee.value = rectFrom(start.pt, e.pt)
    else if (mode === 'move' && (dragOffset.value || dragged(e))) dragOffset.value = { x: e.pt.x - start.pt.x, y: e.pt.y - start.pt.y }
  },
  up() {
    const off = dragOffset.value
    if (off) {
      const sel = selection.value
      editPaths(basePaths.value.map((p) => (sel.has(p.id) ? { ...p, cmds: translate(p.cmds, off.x, off.y) } : p)), true)
    } else if (mode === 'marquee' && marquee.value) {
      const box = marquee.value
      const sel = new Set(start.shift ? selection.value : [])
      for (const p of paths.value) if (contains(box, bounds(p.cmds))) sel.add(p.id)
      selection.value = sel
    }
    arrow.cancel!()
  },
  cancel() {
    mode = null
    marquee.value = null
    dragOffset.value = null
  },
}

export const tools: Record<string, StageTool> = {
  arrow,
  hand,
  zoom,
  pencil,
  line: dragTool(lineCmds, snapAngle, false),
  oval: dragTool(ovalCmds, snapSquare, true),
  rect: dragTool(rectCmds, snapSquare, true),
}

// Flash marks selected fills and lines with a fine dot texture rather than a bounding box.
// The tile is built in whole device pixels and drawn unscaled, so the dots stay crisp at any zoom.
let hatch: CanvasPattern | null = null
let hatchScale = 0
function hatchPattern(ctx: CanvasRenderingContext2D) {
  const k = Math.max(1, Math.round(devicePixelRatio))
  if (!hatch || hatchScale !== k) {
    const c = document.createElement('canvas')
    c.width = c.height = 4 * k
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, k, k)
    g.fillRect(2 * k, 2 * k, k, k)
    g.fillStyle = 'rgba(0,0,0,.3)'
    g.fillRect(2 * k, 0, k, k)
    g.fillRect(0, 2 * k, k, k)
    hatch = ctx.createPattern(c, 'repeat')!
    hatchScale = k
  }
  return hatch
}

/** Editor decorations drawn over the document. Expects the context in screen pixels. */
export function drawOverlay(ctx: CanvasRenderingContext2D) {
  const v = view.value
  const sel = selection.value
  const off = dragOffset.value
  if (sel.size) {
    // Drawn in document space with the cached Path2D objects; the pattern is mapped back to device pixels.
    const pattern = hatchPattern(ctx)
    ctx.save()
    ctx.translate(v.x, v.y)
    ctx.scale(v.zoom, v.zoom)
    if (off) ctx.translate(off.x, off.y)
    pattern.setTransform(ctx.getTransform().inverse()) // pin the dots to whole device pixels
    ctx.fillStyle = ctx.strokeStyle = pattern
    for (const p of paths.value) {
      if (!sel.has(p.id)) continue
      if (p.fill) ctx.fill(path2d(p.cmds), 'evenodd')
      if (p.stroke) {
        ctx.lineWidth = p.stroke.width + 2 / v.zoom
        ctx.stroke(path2d(p.cmds))
      }
    }
    ctx.restore()
  }
  const m = marquee.value
  if (m) {
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 1
    ctx.strokeRect(Math.round(m.x * v.zoom + v.x) + 0.5, Math.round(m.y * v.zoom + v.y) + 0.5, Math.round(m.w * v.zoom), Math.round(m.h * v.zoom))
  }
}
