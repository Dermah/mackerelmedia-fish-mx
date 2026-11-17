import type { Cmd, Point, Rect } from './model'

/** Affine transform [a, b, c, d, tx, ty], the same order canvas setTransform uses. */
export type Matrix = [number, number, number, number, number, number]

export const identity: Matrix = [1, 0, 0, 1, 0, 0]

/** The transform that applies `n` first, then `m`. */
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12 // a collapsed transform still has to be clickable
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]
}

export const apply = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] })

export const translation = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y]
/** Scale keeping the point `o` fixed. */
export const scaleAbout = (sx: number, sy: number, o: Point): Matrix => [sx, 0, 0, sy, o.x - sx * o.x, o.y - sy * o.y]
/** Rotate by `angle` radians (clockwise on screen) about `o`. */
export function rotateAbout(angle: number, o: Point): Matrix {
  const c = Math.cos(angle), s = Math.sin(angle)
  return [c, s, -s, c, o.x - c * o.x + s * o.y, o.y - s * o.x - c * o.y]
}
/** Skew: x shifts by kx per unit of y, y shifts by ky per unit of x, measured from `o`. */
export const skewAbout = (kx: number, ky: number, o: Point): Matrix => [1, ky, kx, 1, -kx * o.y, -ky * o.x]

/** How much the transform enlarges lengths, on average. */
export const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

export const transformCmds = (cmds: Cmd[], m: Matrix): Cmd[] =>
  cmds.map((c) => {
    const out: (string | number)[] = [c[0]]
    for (let i = 1; i < c.length; i += 2) {
      const p = apply(m, { x: c[i] as number, y: c[i + 1] as number })
      out.push(p.x, p.y)
    }
    return out as Cmd
  })

/** Axis-aligned box around a transformed rectangle. */
export function transformRect(r: Rect, m: Matrix): Rect {
  const pts = [apply(m, { x: r.x, y: r.y }), apply(m, { x: r.x + r.w, y: r.y }), apply(m, { x: r.x, y: r.y + r.h }), apply(m, { x: r.x + r.w, y: r.y + r.h })]
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
