import { effectTransform, isNoColor, lerpTransform } from './color'
import type { Matrix } from './matrix'
import type { Item, Keyframe, Layer, Path, Point } from './model'
import { morphAt, prepareMorph, type Morph } from './morph'
import { apply, multiply, rotateAbout } from './matrix'
import { pointOn } from './geom'

/** A motion or shape tween, stored on the keyframe it starts from. It runs to the next keyframe on the layer. */
export type Tween = {
  /** motion: groups, symbols and text move; shape: the raw drawing morphs into the next keyframe's. */
  kind: 'motion' | 'shape'
  /** Shape tweens: Flash's Blend setting (Distributive smooths the shapes in between; Angular keeps corners). */
  blend?: 'distributive' | 'angular'
  /** -100 (ease in: starts slow) to 100 (ease out: ends slow), as in Flash's Ease field. */
  ease: number
  /** auto: the shorter way round; none: keep the start angle; cw/ccw: add `times` full turns that way. */
  rotate: 'auto' | 'none' | 'cw' | 'ccw'
  times: number
  /** Off: keep the start size throughout. */
  scale: boolean
  /** On a motion guide: turn with the guide's line as it goes (Orient to Path). */
  orient?: boolean
}
export const defaultTween: Tween = { kind: 'motion', ease: 0, rotate: 'auto', times: 1, scale: true }

const TAU = 2 * Math.PI
const wrap = (a: number) => a - TAU * Math.round(a / TAU) // into [-pi, pi]

// A matrix as Flash's tween parts: position, x and y scale, and the angles of the two axes
// (equal unless skewed). Interpolating these keeps a turning object rigid, unlike lerping a..d.
function decompose(m: Matrix) {
  const [a, b, c, d, x, y] = m
  const flip = a * d - b * c < 0 ? -1 : 1
  return { x, y, sx: Math.hypot(a, b), sy: flip * Math.hypot(c, d), ry: Math.atan2(b, a), rx: Math.atan2(-c * flip, d * flip) }
}

/** Interpolates two poses; `pivot` (item coordinates) is the point that travels in a straight line while the item turns and scales about it. */
export function tweenMatrix(m0: Matrix, m1: Matrix, t: number, tw: Tween, pivot = { x: 0, y: 0 }): Matrix {
  const p = decompose(m0), q = decompose(m1)
  let turn = wrap(q.ry - p.ry)
  if (tw.rotate === 'none') turn = 0
  // canvas y points down, so a positive angle turns clockwise on screen
  if (tw.rotate === 'cw') turn = (turn < 0 ? turn + TAU : turn) + TAU * Math.max(0, tw.times)
  if (tw.rotate === 'ccw') turn = (turn > 0 ? turn - TAU : turn) - TAU * Math.max(0, tw.times)
  const lerp = (u: number, v: number) => u + (v - u) * t
  const ry = p.ry + turn * t
  const rx = ry + lerp(wrap(p.rx - p.ry), wrap(q.rx - q.ry)) // skew rides along with the turn
  const sx = tw.scale ? lerp(p.sx, q.sx) : p.sx
  const sy = tw.scale ? lerp(p.sy, q.sy) : p.sy
  const a = sx * Math.cos(ry), b = sx * Math.sin(ry), c = -sy * Math.sin(rx), d = sy * Math.cos(rx)
  const at = (m: Matrix) => ({ x: m[0] * pivot.x + m[2] * pivot.y + m[4], y: m[1] * pivot.x + m[3] * pivot.y + m[5] })
  const p0 = at(m0), p1 = at(m1)
  const px = lerp(p0.x, p1.x), py = lerp(p0.y, p1.y)
  return [a, b, c, d, px - (a * pivot.x + c * pivot.y), py - (b * pivot.x + d * pivot.y)]
}

/** Flash's ease: a quadratic bend of time that never runs backwards for |ease| <= 100. */
export const easeTime = (t: number, ease: number) => {
  const e = Math.max(-1, Math.min(1, ease / 100))
  return t + e * t * (1 - t)
}

// Groups and instances pair up in order with those of the same kind (and symbol) on the end keyframe.
// Raw shapes don't motion tween; they stay as they are on the start keyframe.
type Moving = Exclude<Item, { type: 'shape' }>
const same = (a: Moving, b: Moving) => a.type === b.type && (a.type !== 'instance' || (b.type === 'instance' && a.symbolId === b.symbolId))
function pairs(from: Item[], to: Item[]) {
  const ends = to.filter((i): i is Moving => i.type !== 'shape')
  const out = new Map<Item, Moving>()
  let j = 0
  for (const i of from) {
    if (i.type === 'shape') continue
    while (j < ends.length && !same(i, ends[j])) j++
    if (j < ends.length) out.set(i, ends[j++])
  }
  return out
}

/** The keyframe a tween on `k` runs to, if the tween is complete; null shows as a broken tween. */
export function tweenEnd(l: Layer, k: Keyframe): Keyframe | null {
  if (!k.tween) return null
  const next = l.keyframes.find((x) => x.index === k.index + k.duration)
  if (!next) return null
  if (k.tween.kind === 'shape') return drawing(k.items).length && drawing(next.items).length ? next : null
  return pairs(k.items, next.items).size ? next : null
}
const drawing = (items: Item[]): Path[] => items.flatMap((i) => (i.type === 'shape' ? i.paths : []))
// matching outlines is the slow part, so it's done once per pair of keyframes
const morphs = new WeakMap<Keyframe, { end: Keyframe; m: Morph[] }>()
function shapeAt(k: Keyframe, end: Keyframe, t: number): Item[] {
  let m = morphs.get(k)
  if (m?.end !== end) {
    const hints = (k.hints ?? []).flatMap((p, i): [Point, Point][] => (end.hints?.[i] ? [[p, end.hints[i]]] : []))
    morphs.set(k, (m = { end, m: prepareMorph(drawing(k.items), drawing(end.items), hints) }))
  }
  const shape = k.items.find((i) => i.type === 'shape')
  const paths = morphAt(m.m, t, k.tween?.blend)
  // groups and symbols on a shape-tweened keyframe stay put, as in Flash
  return shape ? k.items.map((i) => (i === shape ? { ...shape, paths } : i)) : [{ type: 'shape', id: 'morph', paths }, ...k.items]
}

// Motion guides: the guide layer's first line, as points along it with the distance travelled to each.
type Track = { pts: Point[]; at: number[] }
const tracks = new WeakMap<Keyframe, Track | null>()
function trackOf(guide: Keyframe): Track | null {
  if (tracks.has(guide)) return tracks.get(guide)!
  const line = drawing(guide.items).find((p) => p.stroke)
  let track: Track | null = null
  if (line) {
    const pts: Point[] = []
    let from: Point = { x: 0, y: 0 }, start = from
    for (const c of line.cmds) {
      if (c[0] === 'M') {
        if (pts.length) break // the first stroke of the path only
        pts.push((from = start = { x: c[1], y: c[2] }))
        continue
      }
      for (let s = 1; s <= 96; s++) pts.push(pointOn(from, c[0] === 'Z' ? ['L', start.x, start.y] : c, s / 96))
      from = pts.at(-1)!
    }
    const at = [0]
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
    track = pts.length > 1 ? { pts, at } : null
  }
  tracks.set(guide, track)
  return track
}
/** How far along the track the point nearest `p` is. */
function distAlong(tr: Track, p: Point) {
  let best = 0, d = Infinity
  for (let i = 0; i < tr.pts.length - 1; i++) {
    const a = tr.pts[i], b = tr.pts[i + 1], len = tr.at[i + 1] - tr.at[i] || 1
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)))
    const e = Math.hypot(a.x + (b.x - a.x) * u - p.x, a.y + (b.y - a.y) * u - p.y)
    if (e < d) (d = e), (best = tr.at[i] + u * len)
  }
  return best
}
/** The point on the motion guide's line nearest `p` (Snap: dragged instances cling to the guide). */
export function nearestOnGuide(guide: Keyframe, p: Point): Point | null {
  const tr = trackOf(guide)
  return tr && pointAlong(tr, distAlong(tr, p)).p
}
/** The point `s` along the track and the line's direction there. */
function pointAlong(tr: Track, s: number) {
  let i = 0
  while (i < tr.pts.length - 2 && tr.at[i + 1] < s) i++
  const a = tr.pts[i], b = tr.pts[i + 1], u = Math.max(0, Math.min(1, (s - tr.at[i]) / (tr.at[i + 1] - tr.at[i] || 1)))
  return { p: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, angle: Math.atan2(b.y - a.y, b.x - a.x) }
}

/**
 * What `layer` shows at `frame`: the keyframe's items, moved along its tween if it has one. With `guide`
 * (the motion guide's keyframe at this frame), motion tweens carry each item's transformation point along its line.
 */
export function itemsAt(layer: Layer, k: Keyframe, frame: number, guide?: Keyframe): Item[] {
  const end = k.tween && frame > k.index && tweenEnd(layer, k)
  if (!end) return k.items
  const t = easeTime((frame - k.index) / k.duration, k.tween!.ease)
  if (k.tween!.kind === 'shape') return shapeAt(k, end, t)
  const ends = pairs(k.items, end.items)
  return k.items.map((i) => {
    const to = ends.get(i)
    if (!to || i.type === 'shape') return i
    let matrix = tweenMatrix(i.matrix, to.matrix, t, k.tween!, i.pivot)
    const track = guide && trackOf(guide)
    if (track) {
      // from the point of the line nearest where it starts to the point nearest where it ends
      const pv = i.pivot ?? { x: 0, y: 0 }
      const s0 = distAlong(track, apply(i.matrix, pv)), s1 = distAlong(track, apply(to.matrix, pv))
      const here = pointAlong(track, s0 + (s1 - s0) * t), now = apply(matrix, pv)
      matrix = [matrix[0], matrix[1], matrix[2], matrix[3], matrix[4] + here.p.x - now.x, matrix[5] + here.p.y - now.y]
      if (k.tween!.orient) matrix = multiply(rotateAbout(here.angle - pointAlong(track, s0).angle, here.p), matrix)
    }
    const moved = { ...i, matrix }
    if (i.type !== 'instance' || to.type !== 'instance') return moved
    // Colour effects fade between the two keyframes' settings.
    const ct = lerpTransform(effectTransform(i.effect), effectTransform(to.effect), t)
    return isNoColor(ct) ? moved : { ...moved, effect: { kind: 'advanced' as const, ct } }
  })
}
