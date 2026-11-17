import { transformColor, type ColorTransform } from './color'
import { bounds } from './geom'
import { multiply, type Matrix } from './matrix'
import type { Cmd } from './model'

/**
 * A gradient fill. In its own space a linear gradient runs along x from -1 to 1 and a radial one
 * spreads from the origin to radius 1; `matrix` places that space on the shape, which is what the
 * Fill Transform tool edits.
 */
export type Gradient = { kind: 'linear' | 'radial'; stops: { at: number; color: string }[]; matrix: Matrix }
export type Fill = string | Gradient

export const isGradient = (f: Fill | null | undefined): f is Gradient => typeof f === 'object' && f !== null

/** A fill ready to put on a path: gradients are stretched over the path's box, as new Flash fills are. */
export function fillFor(f: Fill, cmds: Cmd[]): Fill {
  if (!isGradient(f)) return f
  const b = bounds(cmds)
  return { ...f, matrix: [b.w / 2 || 1, 0, 0, (f.kind === 'radial' ? b.h : b.w) / 2 || 1, b.x + b.w / 2, b.y + b.h / 2] }
}

/** The fill after its path has been transformed by `m`. */
export const transformFill = (f: Fill, m: Matrix): Fill => (isGradient(f) ? { ...f, matrix: multiply(m, f.matrix) } : f)

/** CSS for showing a fill on a swatch. */
export const fillCss = (f: Fill) =>
  isGradient(f) ? `${f.kind === 'radial' ? 'radial-gradient(circle' : 'linear-gradient(90deg'}, ${f.stops.map((s) => `${s.color} ${s.at * 100}%`).join(', ')})` : f

/** Paints `p` with `f` on `ctx`. Gradients are drawn by clipping to the path and filling gradient space. */
export function fillPath(ctx: CanvasRenderingContext2D, p: Path2D, f: Fill, ct?: ColorTransform) {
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
