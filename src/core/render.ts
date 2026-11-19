import { keyframeAt, type BitmapItem, type Cmd, type Doc, type Instance, type Item, type Path, type Sym, type Timeline } from './model'
import { blockEnd, parentOf, timelineLength } from './timeline'
import { itemsAt } from './tween'
import { drawText, textSize } from './text'
import { fillPath, isBitmapFill } from './fill'
import { componentSize, drawComponent, drawComponentBox, paramOf, type ComponentState } from './components'
import { itemBounds } from './items'
import { combine, effectTransform, isNoColor, transformColor, type ColorTransform } from './color'

// Paths are immutable, so a built Path2D can be cached against the command array.
const cache = new WeakMap<Cmd[], Path2D>()

export function path2d(cmds: Cmd[]): Path2D {
  let p = cache.get(cmds)
  if (!p) {
    p = new Path2D()
    for (const c of cmds) {
      if (c[0] === 'M') p.moveTo(c[1], c[2])
      else if (c[0] === 'L') p.lineTo(c[1], c[2])
      else if (c[0] === 'Q') p.quadraticCurveTo(c[1], c[2], c[3], c[4])
      else if (c[0] === 'C') p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6])
      else p.closePath()
    }
    cache.set(cmds, p)
  }
  return p
}

/** Draws a path. With `outline`, draws only its edge as a hairline in that colour (layer outline mode). */
export function drawPath(ctx: CanvasRenderingContext2D, path: Path, outline?: string, ct?: ColorTransform, doc?: Doc) {
  const paint = (c: string) => (ct ? transformColor(ct, c) : c)
  const p = path2d(path.cmds)
  if (outline) {
    const t = ctx.getTransform()
    ctx.strokeStyle = outline
    ctx.lineWidth = 1 / Math.sqrt(Math.abs(t.a * t.d - t.b * t.c) || 1)
    ctx.stroke(p)
    return
  }
  const f = path.fill
  if (isBitmapFill(f)) {
    // the image tiled through the path; a missing or still-loading image shows grey
    const img = doc?.bitmaps?.[f.bitmapId] && bitmapImage(doc.bitmaps[f.bitmapId].src)
    ctx.save()
    ctx.clip(p, 'evenodd')
    ctx.transform(...f.matrix)
    ctx.fillStyle = (img && ctx.createPattern(img, 'repeat')) || '#c0c0c0'
    ctx.fillRect(-1e5, -1e5, 2e5, 2e5)
    ctx.restore()
  } else if (f) fillPath(ctx, p, f, ct)
  if (path.stroke) {
    ctx.strokeStyle = paint(path.stroke.color)
    ctx.lineWidth = path.stroke.width
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.stroke(p)
  }
}

export type DrawOptions = {
  /** Draw these paths and items offset without changing them, so a drag reuses the same cached Path2D every frame. */
  moved?: { ids: Set<string>; x: number; y: number } | null
  /** Draw every layer as outlines (onion skin outlines), not just layers in outline mode. */
  outline?: boolean
  /** Outline colour inherited from the layer being drawn. */
  color?: string
  /** Colour effect inherited from enclosing instances. */
  ct?: ColorTransform
  /** Player only: the frame a movie clip shows, keyed by where it sits (layer and stacking order), so clips play on their own. */
  clip?: (key: string, sym: Sym) => number
  key?: string
  /** Player only: the frame a button shows (Up, Over or Down); called with the button's transform set on `ctx`. */
  button?: (key: string, sym: Sym, inst: Instance, head: string, ctx: CanvasRenderingContext2D) => number
  /** Player only: the key of the movie clip whose timeline is being drawn ('' for the main timeline). */
  head?: string
  /** The editor: guide layers show, and a mask only masks while it and the layer inside it are both locked (as in Flash). */
  editing?: boolean
  /** Player only: a component's state, called with its unscaled transform set on `ctx` (`w` x `h` is its box). */
  component?: (key: string, sym: Sym, inst: Instance, ctx: CanvasRenderingContext2D, w: number, h: number) => ComponentState
  /** Editor only: Enable Live Preview off draws components as labelled boxes. */
  noPreview?: boolean
}

/** A component instance: drawn at its scaled size without stretching (the transform's scale is taken back out). */
function drawComponentItem(ctx: CanvasRenderingContext2D, doc: Doc, sym: Sym, inst: Instance, opts: DrawOptions, key: string, depth: number) {
  const type = sym.component!, base = componentSize[type], m = inst.matrix
  const sx = Math.hypot(m[0], m[1]) || 1, sy = Math.hypot(m[2], m[3]) || 1, w = base.w * sx, h = base.h * sy
  ctx.save()
  ctx.scale(1 / sx, 1 / sy)
  if (opts.color) {
    ctx.strokeStyle = opts.color
    ctx.lineWidth = 1 / Math.sqrt(Math.abs(ctx.getTransform().a * ctx.getTransform().d - ctx.getTransform().b * ctx.getTransform().c) || 1)
    ctx.strokeRect(0, 0, w, h)
  } else if (opts.noPreview) drawComponentBox(ctx, type, w, h)
  else {
    const state = opts.component?.(key, sym, inst, ctx, w, h) ?? {}
    const name = type === 'ScrollPane' && paramOf(type, inst, 'scrollContent'), inner = name ? Object.values(doc.library).find((s) => s.name === name && !s.component) : null
    const content = inner && depth < 12 ? { size: contentSize(doc, inner), draw: () => drawTimeline(ctx, doc, inner.timeline, 0, { ...opts, key: key + '/pane' }, depth + 1) } : undefined
    drawComponent(ctx, type, inst, w, h, state, content)
  }
  ctx.restore()
}
/** A ScrollPane's content size: from its symbol's origin to the far edges of what it shows on frame 1. */
export function contentSize(doc: Doc, sym: Sym) {
  const items = sym.timeline.layers.flatMap((l) => keyframeAt(l, 0)?.items ?? [])
  let w = 0, h = 0
  for (const i of items) {
    const b = itemBounds(doc, i)
    if (b) (w = Math.max(w, b.x + b.w)), (h = Math.max(h, b.y + b.h))
  }
  return { w, h }
}

/** Which frame of a symbol an instance shows when its parent keyframe has been showing for `local` frames. */
export const symbolFrame = (sym: Sym, inst: Instance, local: number) =>
  // Graphics play in step with their parent; movie clips sit on their first frame in the editor.
  sym.kind === 'graphic' ? ((inst.firstFrame ?? 0) + local) % Math.max(1, timelineLength(sym.timeline)) : 0

// Decoded images by data URL. Drawing starts the decode; `onImageLoad` redraws once it is ready.
const images = new Map<string, HTMLImageElement>()
export const imageLoads = { onload: () => {} }
/** The decoded image for a bitmap, or null while it is still loading. */
export function bitmapImage(src: string): HTMLImageElement | null {
  let img = images.get(src)
  if (!img) {
    img = new Image()
    img.onload = () => imageLoads.onload()
    img.src = src
    images.set(src, img)
  }
  return img.complete && img.naturalWidth ? img : null
}

function drawBitmap(ctx: CanvasRenderingContext2D, doc: Doc, item: BitmapItem, opts: DrawOptions) {
  const b = doc.bitmaps?.[item.bitmapId]
  if (!b) return
  if (opts.color) {
    // outline mode: the image's box
    ctx.strokeStyle = opts.color
    ctx.lineWidth = 1 / Math.sqrt(Math.abs(ctx.getTransform().a * ctx.getTransform().d - ctx.getTransform().b * ctx.getTransform().c) || 1)
    return ctx.strokeRect(0, 0, b.width, b.height)
  }
  const img = bitmapImage(b.src)
  if (!img) return
  ctx.imageSmoothingEnabled = b.smoothing !== false
  if (!opts.ct) return void (ctx.drawImage(img, 0, 0, b.width, b.height), (ctx.imageSmoothingEnabled = true))
  // a colour effect from an enclosing instance: recolour a copy pixel by pixel
  const c = document.createElement('canvas')
  ;[c.width, c.height] = [b.width, b.height]
  const g = c.getContext('2d')!
  g.drawImage(img, 0, 0)
  const data = g.getImageData(0, 0, b.width, b.height)
  const [rm, gm, bm, am, ro, go, bo, ao] = opts.ct
  const d = data.data
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] * rm + ro
    d[i + 1] = d[i + 1] * gm + go
    d[i + 2] = d[i + 2] * bm + bo
    d[i + 3] = d[i + 3] * am + ao
  }
  g.putImageData(data, 0, 0)
  ctx.drawImage(c, 0, 0)
  ctx.imageSmoothingEnabled = true
}

/** Draws a container's items. `local` is how many frames the enclosing keyframe has been showing. */
export function drawItems(ctx: CanvasRenderingContext2D, doc: Doc, items: Item[], opts: DrawOptions = {}, local = 0, depth = 0) {
  const { moved } = opts
  const shifted = (id: string, draw: () => void) => {
    if (!moved?.ids.has(id)) return draw()
    ctx.translate(moved.x, moved.y)
    draw()
    ctx.translate(-moved.x, -moved.y)
  }
  let n = -1 // stacking position among groups, instances and text: raw drawing coming or going doesn't restart clips
  items.forEach((item) => {
    if (item.type !== 'shape') n++
    if (item.type === 'shape') {
      for (const p of item.paths) shifted(p.id, () => drawPath(ctx, p, opts.color, opts.ct, doc))
      return
    }
    shifted(item.id, () => {
      ctx.save()
      ctx.transform(...item.matrix)
      if (item.type === 'group') drawItems(ctx, doc, item.items, opts, local, depth + 1)
      else if (item.type === 'text') drawText(ctx, item, opts.ct)
      else if (item.type === 'bitmap') drawBitmap(ctx, doc, item, opts)
      else {
        const sym = doc.library[item.symbolId]
        // depth guard: a damaged file could have a symbol that contains itself
        const own = effectTransform(item.effect)
        const ct = isNoColor(own) ? opts.ct : opts.ct ? combine(opts.ct, own) : own
        const key = `${opts.key ?? ''}:${n}:${item.symbolId}`
        if (sym?.component) drawComponentItem(ctx, doc, sym, item, opts, key, depth)
        else {
          const clip = sym?.kind === 'movieclip' && opts.clip
          const frame = sym && (clip ? opts.clip!(key, sym) : sym.kind === 'button' && opts.button ? opts.button(key, sym, item, opts.head ?? '', ctx) : symbolFrame(sym, item, local))
          if (sym && depth < 12) drawTimeline(ctx, doc, sym.timeline, frame || 0, { ...opts, ct, key, head: clip ? key : opts.head }, depth + 1)
        }
      }
      ctx.restore()
    })
  })
}

/** Draws one frame of a timeline in its own coordinates; the caller sets the transform. */
export function drawTimeline(ctx: CanvasRenderingContext2D, doc: Doc, timeline: Timeline, frame: number, opts: DrawOptions = {}, depth = 0) {
  const layers = timeline.layers
  const masking = (m: number, i: number) => !opts.editing || (layers[m].locked && layers[i].locked)
  const drawLayer = (i: number) => {
    const layer = layers[i]
    const k = layer.visible && keyframeAt(layer, frame)
    if (!k) return
    const p = parentOf(layers, i), guide = layers[p]?.kind === 'guide' ? keyframeAt(layers[p], frame) : undefined
    const color = opts.outline || layer.outline ? (layer.color ?? '#4f80ff') : opts.color
    drawItems(ctx, doc, itemsAt(layer, k, frame, guide), { ...opts, color, key: `${opts.key ?? ''}/${i}` }, frame - k.index, depth)
  }
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i], p = parentOf(layers, i)
    if (layer.kind === 'folder' || (layer.kind === 'guide' && !opts.editing)) continue
    if (layers[p]?.kind === 'mask' && masking(p, i)) continue // drawn through its mask below
    if (layer.kind !== 'mask') {
      drawLayer(i)
      continue
    }
    const inside = Array.from({ length: blockEnd(layers, i) - i - 1 }, (_, j) => i + 1 + j).filter((c) => parentOf(layers, c) === i && masking(i, c))
    if (!inside.length) {
      if (opts.editing) drawLayer(i) // a mask with nothing masked shows as itself while editing
      continue
    }
    // the masked layers are drawn apart, then kept only where the mask has artwork
    const layer2d = () => {
      const c = document.createElement('canvas')
      c.width = ctx.canvas.width
      c.height = ctx.canvas.height
      const g = c.getContext('2d')!
      g.setTransform(ctx.getTransform())
      return g
    }
    const o = layer2d(), m = layer2d()
    for (const c of [...inside].reverse()) drawTimeline(o, doc, { layers: layers.map((l, j) => (j === c ? { ...l, depth: 0 } : { ...l, visible: false })) }, frame, opts, depth)
    const mask = layers[i], k = mask.visible !== false && keyframeAt(mask, frame)
    if (k) drawItems(m, doc, itemsAt(mask, k, frame), { ...opts, ct: undefined, color: undefined }, frame - k.index, depth)
    // one composite of the whole mask (destination-in clears everything outside each single drawing)
    o.setTransform(1, 0, 0, 1, 0, 0)
    o.globalCompositeOperation = 'destination-in'
    o.drawImage(m.canvas, 0, 0)
    const off = o.canvas
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(off, 0, 0)
    ctx.restore()
  }
}

/**
 * Whether device pixel (x, y) lands on a timeline frame's artwork, drawn with `ctx`'s current
 * transform: fills, strokes, text boxes, and the contents of groups and instances. A button's Hit frame.
 */
export function hitTimeline(ctx: CanvasRenderingContext2D, doc: Doc, timeline: Timeline, frame: number, x: number, y: number, depth = 0): boolean {
  return timeline.layers.some((l) => {
    const k = l.kind !== 'guide' && keyframeAt(l, frame)
    return k && hitItems(ctx, doc, k.items, x, y, depth)
  })
}

function hitItems(ctx: CanvasRenderingContext2D, doc: Doc, items: Item[], x: number, y: number, depth: number): boolean {
  return items.some((item) => {
    if (item.type === 'shape')
      return item.paths.some((p) => {
        const p2 = path2d(p.cmds)
        if (p.fill && ctx.isPointInPath(p2, x, y, 'evenodd')) return true
        if (!p.stroke) return false
        ctx.lineWidth = p.stroke.width
        return ctx.isPointInStroke(p2, x, y)
      })
    ctx.save()
    ctx.transform(...item.matrix)
    const sym = item.type === 'instance' && doc.library[item.symbolId]
    let hit = false
    if (item.type === 'group') hit = hitItems(ctx, doc, item.items, x, y, depth + 1)
    else if (item.type === 'text' || item.type === 'bitmap') {
      const b = item.type === 'bitmap' ? doc.bitmaps?.[item.bitmapId] : null
      const { w, h } = item.type === 'text' ? textSize(item) : { w: b?.width ?? 0, h: b?.height ?? 0 }
      ctx.beginPath()
      ctx.rect(0, 0, w, h)
      hit = ctx.isPointInPath(x, y)
    } else if (sym && sym.component) {
      ctx.beginPath()
      ctx.rect(0, 0, componentSize[sym.component].w, componentSize[sym.component].h)
      hit = ctx.isPointInPath(x, y)
    } else if (sym && depth < 12) hit = hitTimeline(ctx, doc, sym.timeline, sym.kind === 'button' ? hitFrame(sym) : 0, x, y, depth + 1)
    ctx.restore()
    return hit
  })
}

/** A button's Hit frame (the fourth), or its Up frame when it has no fourth frame, as in Flash. */
export const hitFrame = (sym: Sym) => (timelineLength(sym.timeline) >= 4 ? 3 : 0)
