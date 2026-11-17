import type { Cmd, Point, Rect } from './model'

export const lineCmds = (a: Point, b: Point): Cmd[] => [['M', a.x, a.y], ['L', b.x, b.y]]

export const rectCmds = (a: Point, b: Point): Cmd[] => [
  ['M', a.x, a.y], ['L', b.x, a.y], ['L', b.x, b.y], ['L', a.x, b.y], ['Z'],
]

/** Ellipse inscribed in the box a..b, as four cubic arcs. */
export function ovalCmds(a: Point, b: Point): Cmd[] {
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2
  const rx = (b.x - a.x) / 2, ry = (b.y - a.y) / 2
  const kx = rx * 0.5522847498, ky = ry * 0.5522847498
  return [
    ['M', cx + rx, cy],
    ['C', cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry],
    ['C', cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ['C', cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry],
    ['C', cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy],
    ['Z'],
  ]
}

/** Ramer-Douglas-Peucker: drop points closer than `tol` to the simplified line. */
export function simplify(pts: Point[], tol: number): Point[] {
  if (pts.length < 3) return pts
  const a = pts[0], b = pts[pts.length - 1]
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  let worst = 0, at = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]
    const d = len ? Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len : Math.hypot(p.x - a.x, p.y - a.y)
    if (d > worst) (worst = d), (at = i)
  }
  if (worst <= tol) return [a, b]
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)]
}

/** A freehand stroke: simplified, then smoothed with quadratics through segment midpoints. */
export function pencilCmds(raw: Point[], tol: number): Cmd[] {
  const pts = simplify(raw, tol)
  const cmds: Cmd[] = [['M', pts[0].x, pts[0].y]]
  for (let i = 1; i < pts.length - 1; i++) {
    cmds.push(['Q', pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2])
  }
  const end = pts[pts.length - 1]
  cmds.push(['L', end.x, end.y])
  return cmds
}

export const translate = (cmds: Cmd[], dx: number, dy: number): Cmd[] =>
  cmds.map((c) => c.map((v, i) => (i === 0 ? v : (v as number) + (i % 2 ? dx : dy))) as Cmd)

/** Bounding box of all points including control points (so it can slightly overestimate curves). */
export function bounds(cmds: Cmd[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const c of cmds)
    for (let i = 1; i < c.length; i += 2) {
      const x = c[i] as number, y = c[i + 1] as number
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

export const rectFrom = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y),
})

export const contains = (outer: Rect, r: Rect) =>
  r.x >= outer.x && r.y >= outer.y && r.x + r.w <= outer.x + outer.w && r.y + r.h <= outer.y + outer.h

/** Shift-drag for lines: snap b to the nearest 45 degrees around a. */
export function snapAngle(a: Point, b: Point): Point {
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4)
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len }
}

/** Shift-drag for ovals and rectangles: make the box a..b square. */
export function snapSquare(a: Point, b: Point): Point {
  const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
  return { x: a.x + Math.sign(b.x - a.x || 1) * s, y: a.y + Math.sign(b.y - a.y || 1) * s }
}
