import { effectTransform, isNoColor, lerpTransform } from './color'
import type { Matrix } from './matrix'
import type { Item, Keyframe, Layer } from './model'

/** A motion tween, stored on the keyframe it starts from. It runs to the next keyframe on the layer. */
export type Tween = {
  kind: 'motion' // grows: shape
  /** -100 (ease in: starts slow) to 100 (ease out: ends slow), as in Flash's Ease field. */
  ease: number
  /** auto: the shorter way round; none: keep the start angle; cw/ccw: add `times` full turns that way. */
  rotate: 'auto' | 'none' | 'cw' | 'ccw'
  times: number
  /** Off: keep the start size throughout. */
  scale: boolean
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

export function tweenMatrix(m0: Matrix, m1: Matrix, t: number, tw: Tween): Matrix {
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
  return [sx * Math.cos(ry), sx * Math.sin(ry), -sy * Math.sin(rx), sy * Math.cos(rx), lerp(p.x, q.x), lerp(p.y, q.y)]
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
  return next && pairs(k.items, next.items).size ? next : null
}

/** What `layer` shows at `frame`: the keyframe's items, moved along its tween if it has one. */
export function itemsAt(layer: Layer, k: Keyframe, frame: number): Item[] {
  const end = k.tween && frame > k.index && tweenEnd(layer, k)
  if (!end) return k.items
  const t = easeTime((frame - k.index) / k.duration, k.tween!.ease)
  const ends = pairs(k.items, end.items)
  return k.items.map((i) => {
    const to = ends.get(i)
    if (!to || i.type === 'shape') return i
    const moved = { ...i, matrix: tweenMatrix(i.matrix, to.matrix, t, k.tween!) }
    if (i.type !== 'instance' || to.type !== 'instance') return moved
    // Colour effects fade between the two keyframes' settings.
    const ct = lerpTransform(effectTransform(i.effect), effectTransform(to.effect), t)
    return isNoColor(ct) ? moved : { ...moved, effect: { kind: 'advanced' as const, ct } }
  })
}
