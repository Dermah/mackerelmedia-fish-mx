import { transformColor, type ColorTransform } from './color'
import { bounds } from './geom'
import { apply, multiply, type Matrix } from './matrix'
import type { Cmd, Point } from './model'

/**
 * A gradient fill. In its own space a linear gradient runs along x from -1 to 1 and a radial one
 * spreads from the origin to radius 1; `matrix` places that space on the shape, which is what the
 * Fill Transform tool edits.
 */
export type Gradient = { kind: 'linear' | 'radial'; stops: { at: number; color: string }[]; matrix: Matrix }
/** A bitmap fill (Break Apart on a bitmap, or the Mixer's Bitmap type): the image tiled, placed by `matrix`. */
export type BitmapFill = { kind: 'bitmap'; bitmapId: string; matrix: Matrix }
export type Fill = string | Gradient | BitmapFill

export const isGradient = (f: Fill | null | undefined): f is Gradient => typeof f === 'object' && f !== null && f.kind !== 'bitmap'
export const isBitmapFill = (f: Fill | null | undefined): f is BitmapFill => typeof f === 'object' && f !== null && f.kind === 'bitmap'

/** A fill ready to put on a path: gradients are stretched over the path's box, as new Flash fills are. */
export function fillFor(f: Fill, cmds: Cmd[]): Fill {
  if (isBitmapFill(f)) {
    // a new bitmap fill starts tiling at the shape's top-left corner
    const b = bounds(cmds)
    return { ...f, matrix: [1, 0, 0, 1, b.x, b.y] }
  }
  if (!isGradient(f)) return f
  const b = bounds(cmds)
  return { ...f, matrix: [b.w / 2 || 1, 0, 0, (f.kind === 'radial' ? b.h : b.w) / 2 || 1, b.x + b.w / 2, b.y + b.h / 2] }
}

/** The fill after its path has been transformed by `m`. */
export const transformFill = (f: Fill, m: Matrix): Fill => (typeof f === 'object' ? { ...f, matrix: multiply(m, f.matrix) } : f)

// Fill Transform handles, as in Flash MX, at points of the gradient's own space.
export type GradHandle = 'centre' | 'width' | 'rotate' | 'size'
const handleSpots: Record<'linear' | 'radial', [GradHandle, number, number][]> = {
  linear: [['centre', 0, 0], ['width', 1, 0], ['rotate', 1, -1]],
  radial: [['centre', 0, 0], ['width', 1, 0], ['size', Math.SQRT1_2, Math.SQRT1_2], ['rotate', Math.SQRT1_2, -Math.SQRT1_2]],
}
export const gradientHandles = (g: Gradient) => handleSpots[g.kind].map(([h, u, v]) => ({ h, p: apply(g.matrix, { x: u, y: v }) }))
/** The gradient's matrix after dragging `handle` from `from` to `to`. */
export function dragGradient(m: Gradient['matrix'], handle: GradHandle, from: Point, to: Point): Gradient['matrix'] {
  const [a, b, c, d, x, y] = m
  if (handle === 'centre') return [a, b, c, d, x + to.x - from.x, y + to.y - from.y]
  const f = { x: from.x - x, y: from.y - y }, t = { x: to.x - x, y: to.y - y }
  if (handle === 'width') {
    // the new length along the gradient's direction
    const len = Math.hypot(a, b) || 1, k = (t.x * a + t.y * b) / (len * len)
    return Math.abs(k) < 1e-3 ? m : [a * k, b * k, c, d, x, y]
  }
  if (handle === 'size') {
    const k = Math.hypot(t.x, t.y) / (Math.hypot(f.x, f.y) || 1)
    return k < 1e-3 ? m : [a * k, b * k, c * k, d * k, x, y]
  }
  const turn = Math.atan2(t.y, t.x) - Math.atan2(f.y, f.x), cs = Math.cos(turn), sn = Math.sin(turn)
  return [a * cs - b * sn, a * sn + b * cs, c * cs - d * sn, c * sn + d * cs, x, y]
}
/** CSS for showing a fill on a swatch. */
export const fillCss = (f: Fill, bitmapSrc?: string) =>
  isBitmapFill(f) ? (bitmapSrc ? `url("${bitmapSrc}") 0 0 / 16px` : '#c0c0c0') :
  isGradient(f) ? `${f.kind === 'radial' ? 'radial-gradient(circle' : 'linear-gradient(90deg'}, ${f.stops.map((s) => `${s.color} ${s.at * 100}%`).join(', ')})` : f

/** Paints `p` with `f` on `ctx`. Gradients are drawn by clipping to the path and filling gradient space. */
export function fillPath(ctx: CanvasRenderingContext2D, p: Path2D, f: string | Gradient, ct?: ColorTransform) {
  const paint = (c: string) => (ct ? transformColor(ct, c) : c)
  if (!isGradient(f)) {
    ctx.fillStyle = paint(f)
    return ctx.fill(p, 'evenodd')
  }
  const g = f.kind === 'linear' ? ctx.createLinearGradient(-1, 0, 1, 0) : ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  for (const s of f.stops) g.addColorStop(Math.max(0, Math.min(1, s.at)), paint(s.color))
  ctx.save()
  ctx.clip(p, 'evenodd')
  ctx.transform(...f.matrix)
  ctx.fillStyle = g
  ctx.fillRect(-1e4, -1e4, 2e4, 2e4) // clipped to the path; beyond the ends the end colours carry on
  ctx.restore()
}
