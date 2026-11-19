import { effect, signal } from '@preact/signals'
import { anchorPoints, bendSegment, bounds, brushCmds, contains, lineCmds, moveVertex, nearestCmd, rectCmds as boxCmds, ovalCmds, pencilCmds, rectCmds, rectFrom, simplify, snapAngle, snapSquare } from '../core/geom'
import { itemBounds, selectionBounds, transformSelection } from '../core/items'
import { apply, identity, invert, multiply, rotateAbout, scaleAbout, scaleOf, skewAbout, translation, type Matrix } from '../core/matrix'
import { getItems, keyframeAt, newId, type Cmd, type Group, type Instance, type Item, type Path, type Point, type Rect, type Text } from '../core/model'
import { textSize } from '../core/text'
import { componentSize } from '../core/components'
import { dragGradient, fillFor, gradientHandles, isBitmapFill, isGradient, transformFill, type Fill, type GradHandle, type Gradient } from '../core/fill'
import { connected, cutOut, eraseArea, mergeAdd, regionAt } from '../core/merge'
import { bitmapImage, path2d } from '../core/render'
import { traceMask, wandMask } from '../core/trace'
import { parentOf, setHints } from '../core/timeline'
import { nearestOnGuide, tweenEnd } from '../core/tween'
import {
  baseItems, basePaths, brushSize, coarse, eraserSize, commit, committed, ctxMatrix, doc, dragOffset, editItems, editPaths, enterEdit, exitEdit, fillColor, items, layers, loc,
  lasso, marquee, parents, textEdit, textStyle, paths, pxScale, revert, selection, setLoc, strokeColor, strokeWidth, tool, view, zoomAt,
  hideEdges, snapOn, floatPaths, multiSel, transformMulti,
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
      editPaths([...basePaths.value, { id: 'draft', cmds, fill: paintFill(fillColor.value, cmds) }])
    }
  },
  up() {
    if (fillColor.value) {
      const cmds = brushCmds(pts, brushSize.value / pxScale(), 1.5 / pxScale())
      editPaths(mergeAdd(basePaths.value, [{ id: newId(), cmds, fill: paintFill(fillColor.value, cmds) }]), true)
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
    if (item.type === 'text' || item.type === 'bitmap') {
      const b = item.type === 'bitmap' ? doc.value.bitmaps?.[item.bitmapId] : null
      const q = apply(invert(item.matrix), pt), { w, h } = item.type === 'text' ? textSize(item) : { w: b?.width ?? 0, h: b?.height ?? 0 }
      return q.x > -reach && q.y > -reach && q.x < w + reach && q.y < h + reach
    }
    const sym = item.type === 'instance' ? doc.value.library[item.symbolId] : null
    if (sym?.component) {
      // a component is hit anywhere in its box
      const q = apply(invert(item.matrix), pt), { w, h } = componentSize[sym.component], k = reach / (scaleOf(item.matrix) || 1)
      return q.x > -k && q.y > -k && q.x < w + k && q.y < h + k
    }
    const inner = item.type === 'group' ? item.items : sym && depth < 12 ? sym.timeline.layers.flatMap((l) => (l.visible ? (keyframeAt(l, 0)?.items ?? []) : [])) : []
    return hitAny(inner, apply(invert(item.matrix), pt), reach / (scaleOf(item.matrix) || 1), depth + 1)
  })
}
/** The topmost selectable thing under `pt`: a group or instance, else a raw path. */
function hit(pt: Point): Path | Exclude<Item, { type: 'shape' }> | undefined {
  const reach = touchReach()
  // locked groups and symbols (Modify > Arrange > Lock) can't be picked
  for (const item of [...items.value].reverse()) if (item.type !== 'shape' && !item.locked && hitAny([item], pt, reach)) return item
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

/** Paint Bucket and Brush option: a gradient spans the whole stage, and each fill shows its part of it. */
export const lockFill = signal(false)
/** Paint Bucket option: how wide a gap between lines still counts as closed, in screen pixels (Flash's default: small). */
export const gapSize = signal(4)
const paintFill = (color: Fill, cmds: Cmd[]): Fill =>
  lockFill.value && isGradient(color)
    ? transformFill(fillFor(color, rectCmds({ x: 0, y: 0 }, { x: doc.value.width, y: doc.value.height })), invert(ctxMatrix.value))
    : fillFor(color, cmds)

// Paint Bucket: recolours a fill, or fills the area that lines enclose around the click.
const paintBucket: StageTool = {
  down(e) {
    const color = fillColor.value
    if (!color) return
    const h = hitPart(e.pt)
    const list = basePaths.value
    if (h?.part === 'fill') return editPaths(list.map((p) => (p.id === h.path.id ? { ...p, fill: paintFill(color, p.cmds) } : p)), true)
    if (h) return
    const area = regionAt(list, e.pt, gapSize.value / pxScale())
    // empty space between lines: nothing to cut (merging would erase the lines on its edge); drawn first, under them
    if (area) editPaths([{ id: newId(), cmds: area, fill: paintFill(color, area) }, ...list], true)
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
// Polygon mode: click corners (the last side follows the pointer); double-click or click the first corner to close.
export const lassoPolygon = signal(false)
let lassoShift = false, lassoLast = 0
function lassoSelect(pts: Point[]) {
  lasso.value = null
  if (pts.length < 3) return void (lassoShift || (selection.value = new Set()))
  const loop = new Path2D()
  pts.forEach((p, i) => (i ? loop.lineTo(p.x, p.y) : loop.moveTo(p.x, p.y)))
  loop.closePath()
  const inside = (r: Rect) => [[0, 0], [1, 0], [0, 1], [1, 1]].every(([u, v]) => scratch.isPointInPath(loop, r.x + u * r.w, r.y + v * r.h))
  const sel = new Set(lassoShift ? selection.value : [])
  selectCut(pts.map((p, i) => [i ? 'L' : 'M', p.x, p.y] as Cmd).concat([['Z']]), sel)
  for (const item of items.value) {
    if (item.type !== 'shape' && !item.locked) {
      const b = itemBounds(doc.value, item)
      if (b && inside(b)) sel.add(item.id)
    }
  }
  selection.value = sel
}
/** Moves the polygon lasso's trailing corner to the pointer (mouse hover between clicks). */
export const lassoHover = (pt: Point) => lassoPolygon.value && lasso.value && (lasso.value = [...lasso.value.slice(0, -1), pt])
// Magic Wand (a Lasso option): click a broken-apart bitmap to select the joined area of a similar colour.
export const magicWand = signal(false)
export const wandThreshold = signal(10)
function wandSelect(pt: Point, add: boolean) {
  const sel = new Set(add ? selection.value : [])
  const hit = [...paths.value].reverse().find((p) => isBitmapFill(p.fill) && scratch.isPointInPath(path2d(p.cmds), pt.x, pt.y, 'evenodd'))
  const f = hit?.fill, b = isBitmapFill(f) ? doc.value.bitmaps?.[f.bitmapId] : null
  const img = b && bitmapImage(b.src)
  if (!isBitmapFill(f) || !b || !img) return void (selection.value = sel)
  const c = document.createElement('canvas')
  ;[c.width, c.height] = [b.width, b.height]
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0)
  // which tile of the repeating image was clicked, and the pixel in it
  const q = apply(invert(f.matrix), pt), tx = Math.floor(q.x / b.width), ty = Math.floor(q.y / b.height)
  const x = Math.floor(q.x - tx * b.width), y = Math.floor(q.y - ty * b.height)
  const mask = wandMask(g.getImageData(0, 0, b.width, b.height).data, b.width, b.height, x, y, wandThreshold.value)
  const toStage = multiply(f.matrix, translation(tx * b.width, ty * b.height))
  const cmds: Cmd[] = traceMask((i, j) => mask[j * b.width + i] === 1, b.width, b.height).flatMap((loop) =>
    simplify(loop, 0.7).map((p, i): Cmd => { const s = apply(toStage, p); return [i ? 'L' : 'M', s.x, s.y] }).concat([['Z']]))
  if (cmds.length) selectCut(cmds, sel)
  selection.value = sel
}
const lassoTool: StageTool = {
  down(e) {
    start = e
    if (magicWand.value) return wandSelect(e.pt, e.shift)
    if (!lassoPolygon.value || !lasso.value) {
      lassoShift = e.shift
      lassoLast = performance.now()
      return void (lasso.value = lassoPolygon.value ? [e.pt, e.pt] : [e.pt])
    }
    const corners = lasso.value.slice(0, -1), now = performance.now()
    const near = (q: Point) => Math.hypot(e.pt.x - q.x, e.pt.y - q.y) < touchReach()
    const double = now - lassoLast < 400 && near(corners.at(-1)!)
    lassoLast = now
    if (double || (corners.length > 2 && near(corners[0]))) return lassoSelect(corners)
    lasso.value = [...corners, e.pt, e.pt]
  },
  move: (e) => lasso.value && (lasso.value = lassoPolygon.value ? [...lasso.value.slice(0, -1), e.pt] : [...lasso.value, e.pt]),
  up() {
    if (!lassoPolygon.value && lasso.value) lassoSelect(lasso.value)
  },
  cancel: () => (lasso.value = null),
}
// Switching tools or modes drops a polygon in progress.
effect(() => {
  void [tool.value, lassoPolygon.value]
  lasso.value = null
})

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
const editText = (t: Text) => (selection.value = new Set(), (textEdit.value = { id: t.id, pt: { x: t.matrix[4], y: t.matrix[5] }, text: t.text, width: t.width }))
// click: a block that grows as you type; drag: a fixed-width block that wraps (as in Flash)
const textTool: StageTool = {
  down(e) {
    if (textEdit.value) return finishText()
    const h = hit(e.pt)
    if (h && 'type' in h && h.type === 'text') return editText(h)
    start = e
    textEdit.value = { id: null, pt: e.pt, text: '' }
  },
  move(e) {
    const t = textEdit.value
    if (t && !t.id && dragged(e)) textEdit.value = { ...t, pt: { x: Math.min(start.pt.x, e.pt.x), y: start.pt.y }, width: Math.max(10, Math.abs(e.pt.x - start.pt.x)) }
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
  editItems([...list, { type: 'text', id, matrix: translation(t.pt.x, t.pt.y), text: t.text, ...textStyle.value, width: t.width }], true)
  selection.value = new Set([id])
}
effect(() => {
  if (tool.value !== 'text' && tool.value !== 'arrow' && textEdit.peek()) finishText()
})

// Fill Transform, as in Flash MX: click a gradient fill, then drag the centre circle to move the
// gradient, the square to stretch it along its direction, the corner circle to turn it, and (radial)
// the middle circle to resize it evenly. Handles sit at points of the gradient's own space.
let gripping: { id: string; handle: GradHandle; m: Gradient['matrix'] } | null = null
const fillTransform: StageTool = {
  down(e) {
    start = e
    gripping = null
    const reach = touchReach() * 1.5
    for (const p of paths.value) {
      if (!selection.value.has(p.id) || !isGradient(p.fill)) continue
      for (const { h, p: q } of gradientHandles(p.fill))
        if (Math.hypot(e.pt.x - q.x, e.pt.y - q.y) < reach) return void (gripping = { id: p.id, handle: h, m: p.fill.matrix })
    }
    const h = hitPart(e.pt)
    selection.value = new Set(h?.part === 'fill' && isGradient(h.path.fill) ? [h.path.id] : [])
  },
  move(e) {
    if (!gripping || !dragged(e)) return
    const { id, handle, m } = gripping
    const matrix = dragGradient(m, handle, start.pt, e.pt)
    editPaths(basePaths.value.map((p) => (p.id === id && isGradient(p.fill) ? { ...p, fill: { ...p.fill, matrix } } : p)))
  },
  up(e) {
    if (gripping && dragged(e)) commit(doc.value)
    gripping = null
  },
  cancel: () => void (gripping = null),
}

// Shape hints: lettered circles on the keyframes at either end of a shape tween, dragged with the Arrow
// tool onto matching points of the two shapes. Yellow on the start, green on the end, red while off an outline.
export const showShapeHints = signal(true)
/** The shape tween the current frame starts or ends, when it's on that keyframe: where hints show and move. */
export function hintSpot(): { frame: number; hints: Point[]; role: 'start' | 'end' } | null {
  const l = layers.value[loc.value.layer], f = loc.value.frame
  const k = l && showShapeHints.value && keyframeAt(l, f)
  if (!k || k.index !== f) return null
  if (k.tween?.kind === 'shape' && tweenEnd(l, k)) return { frame: f, hints: k.hints ?? [], role: 'start' }
  const prev = l.keyframes.find((x) => x.index + x.duration === f)
  return prev?.tween?.kind === 'shape' && tweenEnd(l, prev) === k ? { frame: f, hints: k.hints ?? [], role: 'end' } : null
}
const onOutline = (pt: Point) => {
  scratch.lineWidth = 6 / pxScale()
  return paths.value.some((p) => scratch.isPointInStroke(path2d(p.cmds), pt.x, pt.y))
}
let hintDrag: { i: number; frame: number; hints: Point[] } | null = null

let mode: 'move' | 'marquee' | 'reshape' | 'hint' | null = null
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
  if (multiSel.value) return transformMulti(translation(off.x, off.y)) // Edit Multiple Frames: every keyframe in range
  const sel = selection.value
  const moved = transformSelection(baseItems.value, sel, translation(off.x, off.y))
  editItems(moved, true)
  floatPaths(sel) // merges with what it landed on once deselected
}

// Snap to Objects on a layer inside a motion guide: a dragged instance or group's transformation
// point clings to the guide's line when it comes within reach, as Flash's did.
function guideSnap(by: Point): Point {
  const ls = layers.value, p = parentOf(ls, loc.value.layer), guide = ls[p]?.kind === 'guide' ? keyframeAt(ls[p], loc.value.frame) : null
  const sel = baseItems.value.filter((i) => selection.value.has(i.id))
  if (!snapOn.value || !guide || sel.length !== 1 || (sel[0].type !== 'instance' && sel[0].type !== 'group')) return by
  const it = sel[0], pv = apply(it.matrix, it.pivot ?? { x: 0, y: 0 }), want = { x: pv.x + by.x, y: pv.y + by.y }
  const on = nearestOnGuide(guide, want)
  return on && Math.hypot(on.x - want.x, on.y - want.y) < touchReach() * 2 ? { x: on.x - pv.x, y: on.y - pv.y } : by
}
const arrow: StageTool = {
  down(e) {
    start = e
    const spot = hintSpot(), reach = touchReach() * 1.5
    const grab = spot ? spot.hints.findIndex((p) => Math.hypot(p.x - e.pt.x, p.y - e.pt.y) < reach) : -1
    if (spot && grab >= 0) return void ((hintDrag = { i: grab, frame: spot.frame, hints: spot.hints }), (mode = 'hint'))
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
    if (double && 'type' in h && h.type !== 'bitmap') return h.type === 'text' ? editText(h) : enterEdit(h) // double-click a group or symbol: edit it in place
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
    if (mode === 'hint' && hintDrag && dragged(e)) {
      // hints snap to the nearest point of an outline, as Flash's did
      let to = e.pt, best = touchReach() * 1.5
      for (const p of paths.value) for (const { p: a } of anchorPoints(p.cmds)) if (Math.hypot(a.x - e.pt.x, a.y - e.pt.y) < best) (best = Math.hypot(a.x - e.pt.x, a.y - e.pt.y)), (to = a)
      doc.value = setHints(committed.value, loc.value, hintDrag.frame, hintDrag.hints.map((p, i) => (i === hintDrag!.i ? to : p)))
    }
    if (mode === 'marquee') marquee.value = rectFrom(start.pt, e.pt)
    else if (mode === 'move' && (dragOffset.value || dragged(e))) dragOffset.value = guideSnap({ x: e.pt.x - start.pt.x, y: e.pt.y - start.pt.y })
    else if (mode === 'reshape' && reshape && dragged(e))
      editPaths('at' in reshape
        ? moveVertex(basePaths.value, reshape.at, e.pt.x - start.pt.x, e.pt.y - start.pt.y)
        : bendSegment(basePaths.value, reshape.id, reshape.i, start.pt, e.pt))
  },
  up(e) {
    const off = dragOffset.value
    if (mode === 'hint') {
      if (dragged(e)) commit(doc.value)
    } else if (mode === 'reshape') {
      if (dragged(e)) commit(doc.value)
      else if (reshape) selection.value = new Set([hit(start.pt)!.id]) // just a click: select the line
    } else if (off) dropMoved(off)
    else if (mode === 'marquee' && marquee.value) {
      const box = marquee.value
      const sel = new Set(start.shift ? selection.value : [])
      selectCut(boxCmds({ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y + box.h }), sel)
      for (const item of items.value) {
        if (item.type !== 'shape' && !item.locked) {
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
    hintDrag = null
    reshape = null
    marquee.value = null
    dragOffset.value = null
  },
}

// Free Transform. The box is a rectangle `r` carried by a matrix `F`, so it turns and slants with the
// selection as in Flash: a single group, instance or text takes F from its own matrix; anything else
// starts upright and keeps what it has been given while the same selection stays under Free Transform.
// Where the drag starts decides what it does: a handle scales, the box edge skews, inside moves,
// just outside a corner rotates.
const handleSize = () => (coarse ? 22 : 8) / pxScale()
const handles = [0, 0.5, 1].flatMap((hy) => [0, 0.5, 1].filter((hx) => hx !== 0.5 || hy !== 0.5).map((hx) => ({ hx, hy })))
// `pivot` is the transformation point, in the frame's own coordinates.
type Frame = { r: Rect; F: Matrix; pivot: Point }
let kept: (Frame & { sel: Set<string>; doc: object }) | null = null
/** Bumped when the overlay changes without the document changing (dragging a raw selection's pivot). */
export const overlayTick = signal(0)
const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })
function frameOf(list: Item[] = baseItems.value): Frame | null {
  const sel = selection.value
  const only = sel.size === 1 && list.find((i) => i.type !== 'shape' && sel.has(i.id))
  if (only && 'matrix' in only) {
    const r = itemBounds(doc.value, { ...only, matrix: identity } as Item)
    // a collapsed matrix can't be inverted to find the handles: fall back to the upright box
    // an instance turns about its registration point unless given another, as tweens do
    const pivot = only.pivot ?? (only.type === 'instance' ? { x: 0, y: 0 } : r && centre(r))
    if (r && pivot && Math.abs(only.matrix[0] * only.matrix[3] - only.matrix[1] * only.matrix[2]) > 1e-6) return { r, F: only.matrix, pivot }
  }
  if (kept && kept.sel === sel && kept.doc === committed.value) return kept
  const r = selectionBounds(doc.value, list, sel)
  return r && { r, F: identity, pivot: centre(r) }
}
const at = (f: Frame, hx: number, hy: number) => apply(f.F, { x: f.r.x + hx * f.r.w, y: f.r.y + hy * f.r.h })
// Touch has no hover to reveal the rotate zone, so phones get a visible knob above the top-centre handle,
// or below the bottom one when above would be off the top of the work area or under the info bar.
function knobAt(f: Frame): (Point & { from: Point }) | null {
  if (!coarse) return null
  const mid = at(f, 0.5, 0.5), len = 44 / pxScale()
  const knob = (hy: number) => {
    const from = at(f, 0.5, hy), d = Math.hypot(from.x - mid.x, from.y - mid.y) || 1
    return { x: from.x + ((from.x - mid.x) / d) * len, y: from.y + ((from.y - mid.y) / d) * len, from }
  }
  const up = knob(0)
  const screenY = apply(ctxMatrix.value, up).y * view.value.zoom + view.value.y
  return screenY < 40 ? knob(1) : up
}
/** A resize cursor along the on-screen direction of the local vector (x, y). */
function dirCursor(F: Matrix, x: number, y: number) {
  const a = ((Math.atan2(F[1] * x + F[3] * y, F[0] * x + F[2] * y) * 180) / Math.PI + 360) % 180
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(a / 45) % 4]
}
let transform: ((e: ToolEvent) => Matrix) | null = null
let live: Matrix = identity // the drag's matrix so far, so the box can follow it
type Grab = { cursor: string; make: (e: ToolEvent) => Matrix }
// Circular-arrow cursor shown where a drag would rotate.
const rotateCursor = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M15 5A7 7 0 1 0 17 11" fill="none" stroke="#fff" stroke-width="4"/><path d="M15 5A7 7 0 1 0 17 11" fill="none" stroke="#000" stroke-width="1.5"/><path d="M11 2h6v6z" stroke="#fff"/></svg>')}") 10 10, alias`

/** What a drag starting at `s` would do to the box, or null if it misses it. */
function transformFor(f: Frame, s: Point): Grab | null {
  const { r: box, F } = f
  const inv = invert(F)
  const local = (p: Point) => apply(inv, p)
  const pt = local(s)
  // handle reach in local units, per axis, so a stretched box keeps finger-sized handles
  const hs = handleSize()
  const hx_ = hs / (Math.hypot(F[0], F[1]) || 1), hy_ = hs / (Math.hypot(F[2], F[3]) || 1)
  // scale and skew are worked out in the box's own frame, then carried back out to the stage
  const out = (L: Matrix) => multiply(F, multiply(L, inv))
  const c = apply(F, f.pivot) // turning is about the transformation point
  const rotate: Grab = { cursor: rotateCursor, make: (e) => {
    const turn = Math.atan2(e.pt.y - c.y, e.pt.x - c.x) - Math.atan2(s.y - c.y, s.x - c.x)
    return rotateAbout(e.shift ? Math.round(turn / (Math.PI / 4)) * (Math.PI / 4) : turn, c) // shift: 45 degree steps
  } }
  const knob = knobAt(f)
  if (knob && Math.hypot(s.x - knob.x, s.y - knob.y) < hs) return rotate
  const ratio = (now: number, from: number, anchor: number) => (Math.abs(from - anchor) < 1e-6 ? 1 : (now - anchor) / (from - anchor))
  for (const { hx, hy } of handles) {
    if (Math.abs(pt.x - (box.x + hx * box.w)) > hx_ || Math.abs(pt.y - (box.y + hy * box.h)) > hy_) continue
    const opposite = { x: box.x + (1 - hx) * box.w, y: box.y + (1 - hy) * box.h }
    return { cursor: dirCursor(F, (hx - 0.5) * box.w, (hy - 0.5) * box.h), make: (e) => {
      const anchor = e.alt ? f.pivot : opposite // Alt scales about the transformation point
      const p = local(e.pt)
      let sx = hx === 0.5 ? 1 : ratio(p.x, pt.x, anchor.x)
      let sy = hy === 0.5 ? 1 : ratio(p.y, pt.y, anchor.y)
      if (e.shift && hx !== 0.5 && hy !== 0.5) {
        const k = Math.max(Math.abs(sx), Math.abs(sy)) // shift on a corner keeps proportions
        sx = k * Math.sign(sx || 1)
        sy = k * Math.sign(sy || 1)
      }
      return out(scaleAbout(sx, sy, anchor))
    } }
  }
  const inside = pt.x >= box.x - hx_ && pt.x <= box.x + box.w + hx_ && pt.y >= box.y - hy_ && pt.y <= box.y + box.h + hy_
  if (inside) {
    // an edge skews about the opposite edge, or with Alt about the transformation point
    const skewX = (opp: number) => (e: ToolEvent) => {
      const a = e.alt ? f.pivot.y : opp
      return out(skewAbout((local(e.pt).x - pt.x) / (pt.y - a || 1), 0, { x: 0, y: a }))
    }
    const skewY = (opp: number) => (e: ToolEvent) => {
      const a = e.alt ? f.pivot.x : opp
      return out(skewAbout(0, (local(e.pt).y - pt.y) / (pt.x - a || 1), { x: a, y: 0 }))
    }
    const edges = [
      { d: Math.abs(pt.y - box.y) / hy_, cursor: dirCursor(F, 1, 0), make: skewX(box.y + box.h) },
      { d: Math.abs(pt.y - box.y - box.h) / hy_, cursor: dirCursor(F, 1, 0), make: skewX(box.y) },
      { d: Math.abs(pt.x - box.x) / hx_, cursor: dirCursor(F, 0, 1), make: skewY(box.x + box.w) },
      { d: Math.abs(pt.x - box.x - box.w) / hx_, cursor: dirCursor(F, 0, 1), make: skewY(box.x) },
    ].sort((a, b) => a.d - b.d)
    if (edges[0].d <= 0.5) return edges[0]
    return { cursor: 'move', make: (e) => translation(e.pt.x - s.x, e.pt.y - s.y) }
  }
  const nearCorner = [0, 1].some((hx) => [0, 1].some((hy) => { const p = at(f, hx, hy); return Math.hypot(s.x - p.x, s.y - p.y) < hs * 3.5 }))
  return nearCorner ? rotate : null
}

/** Cursor for the Free Transform tool hovering at `pt`, so the scale, skew and rotate zones are findable. */
export function transformCursor(pt: Point) {
  const f = frameOf()
  const p = f && apply(f.F, f.pivot)
  if (p && Math.hypot(pt.x - p.x, pt.y - p.y) < handleSize() * 0.8) return 'move'
  return (f && transformFor(f, pt)?.cursor) ?? 'default'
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

// Dragging the transformation point (the white circle) moves it. A group's, instance's or text's is
// saved with it; a raw selection's lasts while it stays selected under Free Transform.
let pivotDrag: Frame | null = null
let pivotLast = 0 // when the transformation point was last pressed, for double-click
let livePivot: Point | null = null // shown while dragging; saved on release
function setPivot(f: Frame, pt: Point, final: boolean) {
  const pivot = apply(invert(f.F), pt)
  const sel = selection.value
  const only = sel.size === 1 && baseItems.value.find((i) => i.type !== 'shape' && sel.has(i.id))
  livePivot = final ? null : pivot
  if (only && final) return editItems(baseItems.value.map((i) => (i === only ? { ...only, pivot } : i)), true)
  if (!only) kept = { ...f, pivot, sel, doc: committed.value }
  overlayTick.value++
}
const freeTransform: StageTool = {
  down(e) {
    start = e
    const f = frameOf()
    const p = f && apply(f.F, f.pivot)
    if (f && p && Math.hypot(e.pt.x - p.x, e.pt.y - p.y) < handleSize() * 0.8) {
      // double-click the transformation point: back to the middle of the box
      if (performance.now() - pivotLast < 400) return void ((pivotLast = 0), setPivot(f, apply(f.F, centre(f.r)), true))
      pivotLast = performance.now()
      return void (pivotDrag = f)
    }
    transform = (f && transformFor(f, e.pt)?.make) ?? null
    if (!transform) arrow.down!(e) // nothing grabbed: behave as the Arrow tool, to pick what to transform
  },
  move(e) {
    if (pivotDrag) return setPivot(pivotDrag, e.pt, false)
    if (!transform) return arrow.move!(e)
    if (dragged(e)) editItems(transformSelection(baseItems.value, selection.value, (live = transform(e))))
  },
  up(e) {
    if (pivotDrag) {
      if (dragged(e)) setPivot(pivotDrag, e.pt, true)
      livePivot = null
      overlayTick.value++
      return void (pivotDrag = null)
    }
    if (!transform) return arrow.up!(e)
    const f = frameOf()
    if (dragged(e)) {
      commit(doc.value)
      floatPaths(selection.value)
      if (f) kept = { r: f.r, F: multiply(live, f.F), pivot: f.pivot, sel: selection.value, doc: committed.value }
    } else revert()
    transform = null
    live = identity
  },
  cancel() {
    transform = null
    pivotDrag = livePivot = null
    live = identity
    arrow.cancel!()
  },
}

/** Snap to Objects: for the drawing tools, the nearest line or fill point within reach of `pt`. */
export function snapped(pt: Point): Point {
  if (!snapOn.value || !['line', 'oval', 'rect', 'pen'].includes(tool.value)) return pt
  let best = pt, reach = 8 / pxScale()
  for (const p of paths.value)
    for (const { p: a } of anchorPoints(p.cmds)) {
      const d = Math.hypot(a.x - pt.x, a.y - pt.y)
      if (d < reach) (reach = d), (best = a)
    }
  return best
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
  if (sel.size && !hideEdges.value) {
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
        // the gradient's extent (end lines, or its circle) and its handles
        const hs = (coarse ? 8 : 5) * px, g = p.fill
        ctx.save()
        ctx.strokeStyle = '#000'
        ctx.fillStyle = '#fff'
        ctx.lineWidth = px
        ctx.beginPath()
        if (g.kind === 'linear') for (const u of [-1, 1]) {
          const q0 = apply(g.matrix, { x: u, y: -1 }), q1 = apply(g.matrix, { x: u, y: 1 })
          ctx.moveTo(q0.x, q0.y)
          ctx.lineTo(q1.x, q1.y)
        }
        else for (let k = 0; k <= 48; k++) {
          const q = apply(g.matrix, { x: Math.cos((k / 48) * 2 * Math.PI), y: Math.sin((k / 48) * 2 * Math.PI) })
          k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)
        }
        ctx.stroke()
        for (const { h, p: q } of gradientHandles(g)) {
          ctx.beginPath()
          if (h === 'width') ctx.rect(q.x - hs / 2, q.y - hs / 2, hs, hs)
          else ctx.arc(q.x, q.y, hs * (h === 'centre' ? 0.5 : 0.7), 0, 2 * Math.PI)
          ctx.fill()
          ctx.stroke()
        }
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
    // the box turns and slants with the item, as in Flash; Free Transform draws its own box instead
    for (const item of tool.value === 'freeTransform' ? [] : items.value) {
      if (item.type === 'shape' || !sel.has(item.id)) continue
      const b = itemBounds(doc.value, { ...item, matrix: identity } as Item)
      if (!b) continue
      ctx.beginPath()
      for (const [hx, hy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const p = apply(item.matrix, { x: b.x + hx * b.w, y: b.y + hy * b.h })
        ctx.lineTo(p.x, p.y)
      }
      ctx.closePath()
      ctx.stroke()
    }
    ctx.restore()
    const base = tool.value === 'freeTransform' && !off && frameOf()
    if (base) {
      const f = { r: base.r, F: multiply(live, base.F), pivot: livePivot ?? base.pivot } // follows the drag in progress
      const hs = (coarse ? 10 : 6) * px
      ctx.strokeStyle = ctx.fillStyle = '#000'
      ctx.lineWidth = px
      ctx.beginPath()
      for (const [hx, hy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) ctx.lineTo(at(f, hx, hy).x, at(f, hx, hy).y)
      ctx.closePath()
      ctx.stroke()
      for (const { hx, hy } of handles) ctx.fillRect(at(f, hx, hy).x - hs / 2, at(f, hx, hy).y - hs / 2, hs, hs)
      const knob = knobAt(f)
      if (knob) {
        ctx.beginPath()
        ctx.moveTo(knob.from.x, knob.from.y)
        ctx.lineTo(knob.x, knob.y)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(knob.x, knob.y, hs * 0.7, 0, 2 * Math.PI)
        ctx.fillStyle = '#fff'
        ctx.fill()
        ctx.stroke()
      }
      // the transformation point: a small white circle
      const p = apply(f.F, f.pivot)
      ctx.beginPath()
      ctx.arc(p.x, p.y, hs * 0.6, 0, 2 * Math.PI)
      ctx.fillStyle = '#fff'
      ctx.fill()
      ctx.stroke()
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
  const spot = hintSpot()
  if (spot) {
    const r = (coarse ? 11 : 7) * px
    ctx.font = `bold ${r * 1.4}px Tahoma, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = px
    spot.hints.forEach((p, i) => {
      ctx.beginPath()
      ctx.arc(p.x, p.y, r, 0, 2 * Math.PI)
      ctx.fillStyle = !onOutline(p) ? '#f33' : spot.role === 'start' ? '#fe0' : '#4c4'
      ctx.fill()
      ctx.strokeStyle = '#000'
      ctx.stroke()
      ctx.fillStyle = '#000'
      ctx.fillText(String.fromCharCode(97 + i), p.x, p.y + px)
    })
  }
  ctx.restore()
}
