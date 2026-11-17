import { effect } from '@preact/signals'
import { anchorPoints, bendSegment, bounds, brushCmds, contains, lineCmds, moveVertex, nearestCmd, rectCmds as boxCmds, ovalCmds, pencilCmds, rectCmds, rectFrom, snapAngle, snapSquare } from '../core/geom'
import { itemBounds, selectionBounds, transformSelection } from '../core/items'
import { apply, invert, rotateAbout, scaleAbout, scaleOf, skewAbout, translation, type Matrix } from '../core/matrix'
import { getItems, keyframeAt, newId, type Cmd, type Group, type Instance, type Item, type Path, type Point, type Rect, type Text } from '../core/model'
import { textSize } from '../core/text'
import { fillFor, isGradient, type Gradient } from '../core/fill'
import { connected, cutOut, eraseArea, mergeAdd, regionAt } from '../core/merge'
import { path2d } from '../core/render'
import {
  baseItems, basePaths, brushSize, coarse, eraserSize, commit, committed, ctxMatrix, doc, dragOffset, editItems, editPaths, enterEdit, exitEdit, fillColor, items, layers, loc,
  lasso, marquee, parents, textEdit, textStyle, paths, pxScale, revert, selection, setLoc, strokeColor, strokeWidth, tool, view, zoomAt,
} from './state'

/** Pointer position in the coordinates of the container being edited (`pt`) and in screen pixels. */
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
  const shape = (e: ToolEvent) => {
    const cmds = make(start.pt, e.shift ? snap(start.pt, e.pt) : e.pt)
    const made: Path[] = []
    if (filled && fillColor.value) made.push({ id: newId(), cmds, fill: fillFor(fillColor.value, cmds) })
    if (stroke()) made.push({ id: newId(), cmds, stroke: stroke() })
    return made
  }
  const preview = (e: ToolEvent) => editPaths([...basePaths.value, ...shape(e)])
  return {
    down: (e) => (start = e),
    move: preview,
    up(e) {
      if (!dragged(e)) return revert()
      editPaths(mergeAdd(basePaths.value, shape(e)), true)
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
    editPaths(mergeAdd(basePaths.value, [{ id: newId(), cmds: pencilCmds(pts, 1.5 / pxScale()), stroke: stroke() }]), true)
  },
}

// Brush: paints a filled band in the fill colour.
const brush: StageTool = {
  down(e) {
    pts = [e.pt]
    brush.move!(e)
  },
  move(e) {
    if (pts.at(-1) !== e.pt) pts.push(e.pt)
    if (fillColor.value) {
      const cmds = brushCmds(pts, brushSize.value / pxScale(), 1 / pxScale())
      editPaths([...basePaths.value, { id: 'draft', cmds, fill: fillFor(fillColor.value, cmds) }])
    }
  },
  up() {
    if (fillColor.value) {
      const cmds = brushCmds(pts, brushSize.value / pxScale(), 1.5 / pxScale())
      editPaths(mergeAdd(basePaths.value, [{ id: newId(), cmds, fill: fillFor(fillColor.value, cmds) }]), true)
    }
  },
}

// Pen: click for corner points, drag for smooth ones. Clicking the first point closes the path
// (filled with the fill colour); double-click, Enter, Escape or another tool ends an open one.
type Anchor = { p: Point; out: Point } // `out` is the outgoing handle, relative to p; the incoming one mirrors it
let anchors: Anchor[] = []
let penDown = false
let penLast = 0
function penCmds(list: Anchor[], close: boolean): Cmd[] {
  const cmds: Cmd[] = [['M', list[0].p.x, list[0].p.y]]
  const seg = (a: Anchor, b: Anchor) => {
    const plain = !a.out.x && !a.out.y && !b.out.x && !b.out.y
    cmds.push(plain ? ['L', b.p.x, b.p.y] : ['C', a.p.x + a.out.x, a.p.y + a.out.y, b.p.x - b.out.x, b.p.y - b.out.y, b.p.x, b.p.y])
  }
  for (let i = 1; i < list.length; i++) seg(list[i - 1], list[i])
  if (close) seg(list[list.length - 1], list[0]), cmds.push(['Z'])
  return cmds
}
function penPreview() {
  const s = stroke() ?? { color: '#000000', width: 1 / pxScale() } // a hairline guide even with no stroke colour
  if (anchors.length) editPaths([...basePaths.value, { id: 'draft', cmds: penCmds(anchors, false), stroke: s }])
}
export function finishPen(close = false) {
  const list = anchors
  anchors = []
  if (list.length < 2) return revert()
  const cmds = penCmds(list, close)
  const made: Path[] = []
  if (close && fillColor.value) made.push({ id: newId(), cmds, fill: fillFor(fillColor.value, cmds) })
  if (stroke()) made.push({ id: newId(), cmds, stroke: stroke() })
  made.length ? editPaths(mergeAdd(basePaths.value, made), true) : revert()
}
export const penBusy = () => anchors.length > 0
const pen: StageTool = {
  down(e) {
    start = e
    penDown = true
    const now = performance.now()
    const first = anchors[0]?.p
    const near = (q: Point) => Math.hypot(e.pt.x - q.x, e.pt.y - q.y) < touchReach()
    if (anchors.length > 2 && near(first)) return (penDown = false), finishPen(true)
    const last = anchors.at(-1)
    if (last && now - penLast < 400 && near(last.p)) return (penDown = false), finishPen() // double-click ends it
    penLast = now
    const p = last && e.shift ? snapAngle(last.p, e.pt) : e.pt
    anchors = [...anchors, { p, out: { x: 0, y: 0 } }]
    penPreview()
  },
  move(e) {
    const a = anchors.at(-1)
    if (!penDown || !a || !dragged(e)) return
    anchors = [...anchors.slice(0, -1), { p: a.p, out: { x: e.pt.x - a.p.x, y: e.pt.y - a.p.y } }]
    penPreview()
  },
  up: () => void (penDown = false),
  cancel() {
    anchors = []
    penDown = false
  },
}
// Switching tools finishes a path in progress.
effect(() => {
  if (tool.value !== 'pen' && penBusy()) finishPen()
})

// Hit testing uses the canvas's own point-in-path on a scratch context, in container coordinates.
const scratch = document.createElement('canvas').getContext('2d')!
const touchReach = () => ((coarse ? 14 : 4) * 2) / pxScale()

function hitPath(p: Path, pt: Point, reach: number) {
  const p2 = path2d(p.cmds)
  if (p.stroke) {
    scratch.lineWidth = Math.max(p.stroke.width, reach)
    if (scratch.isPointInStroke(p2, pt.x, pt.y)) return true
  }
  return !!p.fill && scratch.isPointInPath(p2, pt.x, pt.y, 'evenodd')
}
/** Whether `pt` lands on any artwork in `list`, looking inside groups and symbols. */
function hitAny(list: Item[], pt: Point, reach: number, depth = 0): boolean {
  return list.some((item) => {
    if (item.type === 'shape') return item.paths.some((p) => hitPath(p, pt, reach))
    if (item.type === 'text') {
      const q = apply(invert(item.matrix), pt), { w, h } = textSize(item)
      return q.x > -reach && q.y > -reach && q.x < w + reach && q.y < h + reach
    }
    const sym = item.type === 'instance' ? doc.value.library[item.symbolId] : null
    const inner = item.type === 'group' ? item.items : sym && depth < 12 ? sym.timeline.layers.flatMap((l) => (l.visible ? (keyframeAt(l, 0)?.items ?? []) : [])) : []
    return hitAny(inner, apply(invert(item.matrix), pt), reach / (scaleOf(item.matrix) || 1), depth + 1)
  })
}
/** The topmost selectable thing under `pt`: a group or instance, else a raw path. */
function hit(pt: Point): Path | Exclude<Item, { type: 'shape' }> | undefined {
  const reach = touchReach()
  for (const item of [...items.value].reverse()) if (item.type !== 'shape' && hitAny([item], pt, reach)) return item
  return [...paths.value].reverse().find((p) => hitPath(p, pt, reach))
}

/** Arrow tool: clicking artwork on another unlocked layer makes that layer current, as in Flash. */
export function pickLayer(pt: Point) {
  if (loc.value.groups?.length) return
  const reach = touchReach()
  const at = layers.value.findIndex((l, i) => l.visible && !l.locked && hitAny(getItems(doc.value, { ...loc.value, layer: i }) ?? [], pt, reach))
  if (at >= 0) setLoc({ layer: at })
}

/** Which part of the topmost raw path under `pt` was hit: its outline or its fill. */
function hitPart(pt: Point): { path: Path; part: 'stroke' | 'fill' } | null {
  const reach = touchReach()
  for (const p of [...paths.value].reverse()) {
    const p2 = path2d(p.cmds)
    scratch.lineWidth = Math.max(p.stroke?.width ?? 0, reach)
    if (p.stroke && scratch.isPointInStroke(p2, pt.x, pt.y)) return { path: p, part: 'stroke' }
    if (p.fill && scratch.isPointInPath(p2, pt.x, pt.y, 'evenodd')) return { path: p, part: 'fill' }
  }
  return null
}

// Eyedropper: picks up a fill or line colour and switches to the tool that applies it, as in Flash.
const dropper: StageTool = {
  down(e) {
    const h = hitPart(e.pt)
    if (!h) return
    if (h.part === 'stroke') {
      strokeColor.value = h.path.stroke!.color
      strokeWidth.value = h.path.stroke!.width
      tool.value = 'inkBottle'
    } else {
      fillColor.value = h.path.fill!
      tool.value = 'paintBucket'
    }
  },
}

// Paint Bucket: recolours a fill, or fills the area that lines enclose around the click.
const paintBucket: StageTool = {
  down(e) {
    const color = fillColor.value
    if (!color) return
    const h = hitPart(e.pt)
    const list = basePaths.value
    if (h?.part === 'fill') return editPaths(list.map((p) => (p.id === h.path.id ? { ...p, fill: fillFor(color, p.cmds) } : p)), true)
    if (h) return
    const area = regionAt(list, e.pt)
    // empty space between lines: nothing to cut (merging would erase the lines on its edge); drawn first, under them
    if (area) editPaths([{ id: newId(), cmds: area, fill: fillFor(color, area) }, ...list], true)
  },
}

// Ink Bottle: recolours a line, or gives a fill without one an outline.
const inkBottle: StageTool = {
  down(e) {
    const s = stroke()
    const h = hitPart(e.pt)
    if (!s || !h) return
    const list = basePaths.value
    if (h.part === 'stroke') return editPaths(list.map((p) => (p.id === h.path.id ? { ...p, stroke: s } : p)), true)
    // a fill's existing outline is recoloured; a fill without one gets one
    const border = connected(list, h.path.id)
    border.delete(h.path.id)
    if (border.size) return editPaths(list.map((p) => (border.has(p.id) ? { ...p, stroke: s } : p)), true)
    editPaths(mergeAdd(list, [{ id: newId(), cmds: h.path.cmds, stroke: s }]), true)
  },
}

// Eraser: rubs out the parts of raw lines and fills it passes over. The cut is worked out at most
// once per frame, from the whole trail, so fast drags on a phone don't queue up geometry work.
let rubbed: Point[] = []
let rubbing = 0
const rub = () => {
  rubbing = 0
  editPaths(eraseArea(basePaths.value, brushCmds(rubbed, eraserSize.value / pxScale(), 1 / pxScale())))
}
const eraser: StageTool = {
  down(e) {
    rubbed = [e.pt]
    rubbing ||= requestAnimationFrame(rub)
  },
  move(e) {
    rubbed.push(e.pt)
    rubbing ||= requestAnimationFrame(rub)
  },
  up() {
    cancelAnimationFrame(rubbing)
    rub()
    if (doc.value !== committed.value) commit(doc.value)
  },
  cancel: () => (cancelAnimationFrame(rubbing), (rubbing = 0)),
}

// Lasso: draw a loop; raw paths and items wholly inside it are selected (Shift adds).
const lassoTool: StageTool = {
  down(e) {
    start = e
    lasso.value = [e.pt]
  },
  move: (e) => lasso.value && (lasso.value = [...lasso.value, e.pt]),
  up() {
    const pts = lasso.value
    lasso.value = null
    if (!pts || pts.length < 3) return void (start.shift || (selection.value = new Set()))
    const loop = new Path2D()
    pts.forEach((p, i) => (i ? loop.lineTo(p.x, p.y) : loop.moveTo(p.x, p.y)))
    loop.closePath()
    const inside = (r: Rect) => [[0, 0], [1, 0], [0, 1], [1, 1]].every(([u, v]) => scratch.isPointInPath(loop, r.x + u * r.w, r.y + v * r.h))
    const sel = new Set(start.shift ? selection.value : [])
    selectCut(pts.map((p, i) => [i ? 'L' : 'M', p.x, p.y] as Cmd).concat([['Z']]), sel)
    for (const item of items.value) {
      if (item.type !== 'shape') {
        const b = itemBounds(doc.value, item)
        if (b && inside(b)) sel.add(item.id)
      }
    }
    selection.value = sel
  },
  cancel: () => (lasso.value = null),
}

// Subselection: click a line or fill to show its points, drag a point to reshape it. Everything
// with a point in the same place (the fill and lines meeting there) follows it.
let grabbed: Point | null = null
const subselect: StageTool = {
  down(e) {
    start = e
    grabbed = null
    const reach = touchReach() * 1.5
    for (const p of paths.value)
      if (selection.value.has(p.id))
        for (const a of anchorPoints(p.cmds))
          if (Math.hypot(e.pt.x - a.p.x, e.pt.y - a.p.y) < reach) return void (grabbed = a.p)
    const h = hitPart(e.pt)
    selection.value = new Set(h ? [h.path.id] : [])
  },
  move(e) {
    if (!grabbed || !dragged(e)) return
    editPaths(moveVertex(basePaths.value, grabbed, e.pt.x - start.pt.x, e.pt.y - start.pt.y))
  },
  up(e) {
    if (grabbed && dragged(e)) commit(doc.value)
    grabbed = null
  },
  cancel: () => void (grabbed = null),
}

// Text: click to start a text block, or click existing text to edit it. Typing happens in a
// box over the stage (see Stage); finishing it stores the text.
const editText = (t: Text) => (selection.value = new Set(), (textEdit.value = { id: t.id, pt: { x: t.matrix[4], y: t.matrix[5] }, text: t.text }))
const textTool: StageTool = {
  down(e) {
    if (textEdit.value) return finishText()
    const h = hit(e.pt)
    if (h && 'type' in h && h.type === 'text') return editText(h)
    textEdit.value = { id: null, pt: e.pt, text: '' }
  },
}
/** Stores the text being typed: a new item, an edit, or (if emptied) a deletion. */
export function finishText() {
  const t = textEdit.value
  textEdit.value = null
  if (!t) return
  const list = baseItems.value
  if (t.id) {
    const old = list.find((i) => i.id === t.id)
    if (!old || (old.type === 'text' && old.text === t.text)) return
    return editItems(t.text.trim() ? list.map((i) => (i.id === t.id ? { ...i, text: t.text } : i)) : list.filter((i) => i.id !== t.id), true)
  }
  if (!t.text.trim()) return
  const id = newId()
  editItems([...list, { type: 'text', id, matrix: translation(t.pt.x, t.pt.y), text: t.text, ...textStyle.value }], true)
  selection.value = new Set([id])
}
effect(() => {
  if (tool.value !== 'text' && tool.value !== 'arrow' && textEdit.peek()) finishText()
})

// Fill Transform: click a gradient fill, then drag its centre to move the gradient, the round
// handle to turn and stretch it, and (radial only) the square handle to stretch it the other way.
const gradientHandles = (g: Gradient) => {
  const [a, b, c, d, x, y] = g.matrix
  return { centre: { x, y }, along: { x: x + a, y: y + b }, ...(g.kind === 'radial' && { across: { x: x + c, y: y + d } }) }
}
let gripping: { id: string; handle: 'centre' | 'along' | 'across'; m: Gradient['matrix'] } | null = null
const fillTransform: StageTool = {
  down(e) {
    start = e
    gripping = null
    const reach = touchReach() * 1.5
    for (const p of paths.value) {
      if (!selection.value.has(p.id) || !isGradient(p.fill)) continue
      for (const [handle, q] of Object.entries(gradientHandles(p.fill)) as [NonNullable<typeof gripping>['handle'], Point][])
        if (Math.hypot(e.pt.x - q.x, e.pt.y - q.y) < reach) return void (gripping = { id: p.id, handle, m: p.fill.matrix })
    }
    const h = hitPart(e.pt)
    selection.value = new Set(h?.part === 'fill' && isGradient(h.path.fill) ? [h.path.id] : [])
  },
  move(e) {
    if (!gripping || !dragged(e)) return
    const { id, handle, m } = gripping
    const [a, b, c, d, x, y] = m
    const matrix: Gradient['matrix'] =
      handle === 'centre' ? [a, b, c, d, x + e.pt.x - start.pt.x, y + e.pt.y - start.pt.y]
      : handle === 'along' ? [e.pt.x - x, e.pt.y - y, c, d, x, y]
      : [a, b, e.pt.x - x, e.pt.y - y, x, y]
    editPaths(basePaths.value.map((p) => (p.id === id && isGradient(p.fill) ? { ...p, fill: { ...p.fill, matrix } } : p)))
  },
  up(e) {
    if (gripping && dragged(e)) commit(doc.value)
    gripping = null
  },
  cancel: () => void (gripping = null),
}

let mode: 'move' | 'marquee' | 'reshape' | null = null
// Arrow tool on an unselected line: drag its end to move the corner, or its middle to bend it.
let reshape: { at: Point } | { id: string; i: number } | null = null
let lastClick = { id: '', t: 0 }

/** Selects the raw drawing inside `cmds`, cutting shapes that straddle it, as Flash's marquee and lasso do. */
function selectCut(cmds: Cmd[], sel: Set<string>) {
  const { paths: next, inside } = cutOut(basePaths.value, cmds)
  if (next !== basePaths.value && next.some((p, i) => p !== basePaths.value[i]) || next.length !== basePaths.value.length) editPaths(next, true)
  inside.forEach((id) => sel.add(id))
}
/** Drops a dragged selection: raw drawing merges with what it lands on. */
function dropMoved(off: Point) {
  const sel = selection.value
  const moved = transformSelection(baseItems.value, sel, translation(off.x, off.y))
  editItems(moved.map((i) => (i.type === 'shape' && i.paths.some((p) => sel.has(p.id)) ? { ...i, paths: mergeAdd(i.paths.filter((p) => !sel.has(p.id)), i.paths.filter((p) => sel.has(p.id))) } : i)), true)
}

const arrow: StageTool = {
  down(e) {
    start = e
    const h = hit(e.pt)
    const now = performance.now()
    const double = lastClick.id === (h?.id ?? 'none') && now - lastClick.t < 400
    lastClick = { id: h?.id ?? 'none', t: double ? 0 : now }
    if (!h) {
      if (double && parents.value.length) return exitEdit() // double-click empty space: step back out
      if (!e.shift) selection.value = new Set()
      mode = 'marquee'
      return
    }
    if (double && 'type' in h) return h.type === 'text' ? editText(h) : enterEdit(h) // double-click a group or symbol: edit it in place
    if (!double && !e.shift && 'cmds' in h && h.stroke && !selection.value.has(h.id)) {
      const reach = touchReach() * 1.5
      const pts = anchorPoints(h.cmds)
      const end = [pts[0], pts.at(-1)!].find((a) => Math.hypot(a.p.x - e.pt.x, a.p.y - e.pt.y) < reach)
      reshape = end ? { at: end.p } : { id: h.id, i: nearestCmd(h.cmds, e.pt) }
      mode = 'reshape'
      return
    }
    let sel = new Set(selection.value)
    if (e.shift) sel.has(h.id) ? sel.delete(h.id) : sel.add(h.id)
    else if (!sel.has(h.id)) sel = new Set([h.id])
    if (double && 'cmds' in h) for (const id of connected(paths.value, h.id)) sel.add(id) // the whole line, or a fill and its outline
    selection.value = sel
    mode = sel.has(h.id) ? 'move' : null
  },
  move(e) {
    if (mode === 'marquee') marquee.value = rectFrom(start.pt, e.pt)
    else if (mode === 'move' && (dragOffset.value || dragged(e))) dragOffset.value = { x: e.pt.x - start.pt.x, y: e.pt.y - start.pt.y }
    else if (mode === 'reshape' && reshape && dragged(e))
      editPaths('at' in reshape
        ? moveVertex(basePaths.value, reshape.at, e.pt.x - start.pt.x, e.pt.y - start.pt.y)
        : bendSegment(basePaths.value, reshape.id, reshape.i, start.pt, e.pt))
  },
  up(e) {
    const off = dragOffset.value
    if (mode === 'reshape') {
      if (dragged(e)) commit(doc.value)
      else if (reshape) selection.value = new Set([hit(start.pt)!.id]) // just a click: select the line
    } else if (off) dropMoved(off)
    else if (mode === 'marquee' && marquee.value) {
      const box = marquee.value
      const sel = new Set(start.shift ? selection.value : [])
      selectCut(boxCmds({ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y + box.h }), sel)
      for (const item of items.value) {
        if (item.type !== 'shape') {
          const b = itemBounds(doc.value, item)
          if (b && contains(box, b)) sel.add(item.id)
        }
      }
      selection.value = sel
    }
    arrow.cancel!()
  },
  cancel() {
    mode = null
    reshape = null
    marquee.value = null
    dragOffset.value = null
  },
}

// Free Transform. The box is the selection's bounding box; where the drag starts decides what it does:
// a handle scales, the box edge skews, inside moves, just outside a corner rotates.
const handleSize = () => (coarse ? 22 : 8) / pxScale()
// Touch has no hover to reveal the rotate zone, so phones get a visible knob above the top-centre handle.
const knobAt = (box: Rect) => (coarse ? { x: box.x + box.w / 2, y: box.y - 44 / pxScale() } : null)
const handles = [0, 0.5, 1].flatMap((hy) => [0, 0.5, 1].filter((hx) => hx !== 0.5 || hy !== 0.5).map((hx) => ({ hx, hy })))
const selBox = () => selectionBounds(doc.value, baseItems.value, selection.value)
let transform: ((e: ToolEvent) => Matrix) | null = null
type Grab = { cursor: string; make: (e: ToolEvent) => Matrix }
// Circular-arrow cursor shown where a drag would rotate.
const rotateCursor = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M15 5A7 7 0 1 0 17 11" fill="none" stroke="#fff" stroke-width="4"/><path d="M15 5A7 7 0 1 0 17 11" fill="none" stroke="#000" stroke-width="1.5"/><path d="M11 2h6v6z" stroke="#fff"/></svg>')}") 10 10, alias`

/** What a drag starting at `s` would do to the selection box, or null if it misses the box. */
function transformFor(box: Rect, s: Point): Grab | null {
  const hs = handleSize()
  const pt = s
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
  const rotate: Grab = { cursor: rotateCursor, make: (e) => {
    const turn = Math.atan2(e.pt.y - c.y, e.pt.x - c.x) - Math.atan2(s.y - c.y, s.x - c.x)
    return rotateAbout(e.shift ? Math.round(turn / (Math.PI / 4)) * (Math.PI / 4) : turn, c) // shift: 45 degree steps
  } }
  const knob = knobAt(box)
  if (knob && Math.hypot(pt.x - knob.x, pt.y - knob.y) < hs) return rotate
  const ratio = (now: number, from: number, anchor: number) => (Math.abs(from - anchor) < 1e-6 ? 1 : (now - anchor) / (from - anchor))
  for (const { hx, hy } of handles) {
    if (Math.abs(pt.x - (box.x + hx * box.w)) > hs || Math.abs(pt.y - (box.y + hy * box.h)) > hs) continue
    const anchor = { x: box.x + (1 - hx) * box.w, y: box.y + (1 - hy) * box.h }
    const cursor = hx === 0.5 ? 'ns-resize' : hy === 0.5 ? 'ew-resize' : hx === hy ? 'nwse-resize' : 'nesw-resize'
    return { cursor, make: (e) => {
      let sx = hx === 0.5 ? 1 : ratio(e.pt.x, s.x, anchor.x)
      let sy = hy === 0.5 ? 1 : ratio(e.pt.y, s.y, anchor.y)
      if (e.shift && hx !== 0.5 && hy !== 0.5) {
        const k = Math.max(Math.abs(sx), Math.abs(sy)) // shift on a corner keeps proportions
        sx = k * Math.sign(sx || 1)
        sy = k * Math.sign(sy || 1)
      }
      return scaleAbout(sx, sy, anchor)
    } }
  }
  const inside = pt.x >= box.x - hs && pt.x <= box.x + box.w + hs && pt.y >= box.y - hs && pt.y <= box.y + box.h + hs
  if (inside) {
    const edges = [
      { d: Math.abs(pt.y - box.y), cursor: 'ew-resize', make: (e: ToolEvent) => skewAbout((e.pt.x - s.x) / (s.y - (box.y + box.h) || 1), 0, { x: 0, y: box.y + box.h }) },
      { d: Math.abs(pt.y - box.y - box.h), cursor: 'ew-resize', make: (e: ToolEvent) => skewAbout((e.pt.x - s.x) / (s.y - box.y || 1), 0, { x: 0, y: box.y }) },
      { d: Math.abs(pt.x - box.x), cursor: 'ns-resize', make: (e: ToolEvent) => skewAbout(0, (e.pt.y - s.y) / (s.x - (box.x + box.w) || 1), { x: box.x + box.w, y: 0 }) },
      { d: Math.abs(pt.x - box.x - box.w), cursor: 'ns-resize', make: (e: ToolEvent) => skewAbout(0, (e.pt.y - s.y) / (s.x - box.x || 1), { x: box.x, y: 0 }) },
    ].sort((a, b) => a.d - b.d)
    if (edges[0].d <= hs / 2) return edges[0]
    return { cursor: 'move', make: (e) => translation(e.pt.x - s.x, e.pt.y - s.y) }
  }
  const nearCorner = [0, 1].some((hx) => [0, 1].some((hy) => Math.hypot(pt.x - box.x - hx * box.w, pt.y - box.y - hy * box.h) < hs * 3.5))
  return nearCorner ? rotate : null
}

/** Cursor for the Free Transform tool hovering at `pt`, so the scale, skew and rotate zones are findable. */
export function transformCursor(pt: Point) {
  const box = selBox()
  return (box && transformFor(box, pt)?.cursor) ?? 'default'
}

// Flash's Arrow cursors: the pointer with a small badge saying what a drag will do.
const arrowWith = (badge: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M1 1v15l4-4 3 6 2-1-3-6h5z" fill="#000" stroke="#fff"/><g fill="none" stroke="#000" stroke-width="1.5">${badge}</g></svg>`)}") 1 1, default`
const bendCursor = arrowWith('<path d="M13 22Q17 14 23 18"/>')
const cornerCursor = arrowWith('<path d="M14 14v8h8"/>')
const moveCursor = arrowWith('<path d="M18 13v10M13 18h10"/>')

/** Cursor for the Arrow hovering at `pt`: the same choices `arrow.down` makes. */
export function arrowCursor(pt: Point) {
  const h = hit(pt)
  if (!h) return 'default'
  if ('cmds' in h && h.stroke && !selection.value.has(h.id)) {
    const reach = touchReach() * 1.5
    const pts = anchorPoints(h.cmds)
    return [pts[0], pts.at(-1)!].some((a) => Math.hypot(a.p.x - pt.x, a.p.y - pt.y) < reach) ? cornerCursor : bendCursor
  }
  return moveCursor
}

/** Right-click selects what is under the pointer first, as Flash does, unless it is already selected. */
export function selectAt(pt: Point) {
  pickLayer(pt)
  const h = hit(pt)
  if (!h) selection.value = new Set()
  else if (!selection.value.has(h.id)) selection.value = new Set([h.id])
}

const freeTransform: StageTool = {
  down(e) {
    start = e
    const box = selBox()
    transform = (box && transformFor(box, e.pt)?.make) ?? null
    if (!transform) arrow.down!(e) // nothing grabbed: behave as the Arrow tool, to pick what to transform
  },
  move(e) {
    if (!transform) return arrow.move!(e)
    if (dragged(e)) editItems(transformSelection(baseItems.value, selection.value, transform(e)))
  },
  up(e) {
    if (!transform) return arrow.up!(e)
    dragged(e) ? commit(doc.value) : revert()
    transform = null
  },
  cancel() {
    transform = null
    arrow.cancel!()
  },
}

export const tools: Record<string, StageTool> = {
  arrow,
  freeTransform,
  brush,
  pen,
  fillTransform,
  text: textTool,
  subselect,
  dropper,
  eraser,
  lasso: lassoTool,
  paintBucket,
  inkBottle,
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
  const px = 1 / pxScale() // one screen pixel, in container units
  ctx.save()
  ctx.translate(v.x, v.y)
  ctx.scale(v.zoom, v.zoom)
  ctx.transform(...ctxMatrix.value)
  if (sel.size) {
    ctx.save()
    if (off) ctx.translate(off.x, off.y)
    // Selected raw paths: dot texture, drawn with the cached Path2D objects and pinned to device pixels.
    const pattern = hatchPattern(ctx)
    pattern.setTransform(ctx.getTransform().inverse())
    ctx.fillStyle = ctx.strokeStyle = pattern
    const sub = tool.value === 'subselect'
    for (const p of paths.value) {
      if (!sel.has(p.id)) continue
      if (tool.value === 'fillTransform' && isGradient(p.fill)) {
        // the gradient's handles: centre, round turn/stretch handle, square stretch handle (radial)
        const hs = (coarse ? 8 : 5) * px
        const { centre, along, across } = gradientHandles(p.fill)
        ctx.save()
        ctx.strokeStyle = '#000'
        ctx.fillStyle = '#fff'
        ctx.lineWidth = px
        ctx.beginPath()
        ctx.moveTo(centre.x, centre.y)
        ctx.lineTo(along.x, along.y)
        if (across) (ctx.moveTo(centre.x, centre.y), ctx.lineTo(across.x, across.y))
        ctx.stroke()
        for (const q of [centre, along]) (ctx.beginPath(), ctx.arc(q.x, q.y, hs * 0.7, 0, 2 * Math.PI), ctx.fill(), ctx.stroke())
        if (across) (ctx.fillRect(across.x - hs / 2, across.y - hs / 2, hs, hs), ctx.strokeRect(across.x - hs / 2, across.y - hs / 2, hs, hs))
        ctx.restore()
        continue
      }
      if (sub) {
        // Subselection shows the path's points rather than the dot texture.
        const s = (coarse ? 8 : 5) * px
        ctx.save()
        ctx.strokeStyle = layers.value[loc.value.layer]?.color ?? '#4f80ff'
        ctx.fillStyle = '#fff'
        ctx.lineWidth = px
        ctx.stroke(path2d(p.cmds))
        for (const a of anchorPoints(p.cmds)) (ctx.fillRect(a.p.x - s / 2, a.p.y - s / 2, s, s), ctx.strokeRect(a.p.x - s / 2, a.p.y - s / 2, s, s))
        ctx.restore()
        continue
      }
      if (p.fill) ctx.fill(path2d(p.cmds), 'evenodd')
      if (p.stroke) {
        ctx.lineWidth = p.stroke.width + 2 * px
        ctx.stroke(path2d(p.cmds))
      }
    }
    // Selected groups and instances: a thin box in the layer's colour.
    ctx.strokeStyle = layers.value[loc.value.layer]?.color ?? '#4f80ff'
    ctx.lineWidth = px
    for (const item of items.value) {
      const b = item.type !== 'shape' && sel.has(item.id) && itemBounds(doc.value, item)
      if (b) ctx.strokeRect(b.x, b.y, b.w, b.h)
    }
    ctx.restore()
    const box = tool.value === 'freeTransform' && !off && selectionBounds(doc.value, items.value, sel)
    if (box) {
      const hs = (coarse ? 10 : 6) * px
      ctx.strokeStyle = ctx.fillStyle = '#000'
      ctx.lineWidth = px
      ctx.strokeRect(box.x, box.y, box.w, box.h)
      for (const { hx, hy } of handles) ctx.fillRect(box.x + hx * box.w - hs / 2, box.y + hy * box.h - hs / 2, hs, hs)
      const knob = knobAt(box)
      if (knob) {
        ctx.beginPath()
        ctx.moveTo(knob.x, box.y)
        ctx.lineTo(knob.x, knob.y)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(knob.x, knob.y, hs * 0.7, 0, 2 * Math.PI)
        ctx.fillStyle = '#fff'
        ctx.fill()
        ctx.stroke()
      }
    }
  }
  if (anchors.length) {
    // the pen's anchor points; the first is drawn hollow-ringed to show where to click to close
    const s = (coarse ? 8 : 5) * px
    ctx.fillStyle = '#fff'
    ctx.strokeStyle = '#000'
    ctx.lineWidth = px
    for (const a of anchors) {
      ctx.fillRect(a.p.x - s / 2, a.p.y - s / 2, s, s)
      ctx.strokeRect(a.p.x - s / 2, a.p.y - s / 2, s, s)
    }
  }
  const trail = lasso.value
  if (trail) {
    ctx.strokeStyle = '#000'
    ctx.lineWidth = px
    ctx.setLineDash([3 * px, 3 * px])
    ctx.beginPath()
    trail.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
    ctx.stroke()
    ctx.setLineDash([])
  }
  const m = marquee.value
  if (m) {
    ctx.strokeStyle = '#000'
    ctx.lineWidth = px
    ctx.strokeRect(m.x, m.y, m.w, m.h)
  }
  ctx.restore()
}
