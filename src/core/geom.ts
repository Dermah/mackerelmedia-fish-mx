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

/**
 * A brush stroke: the outline of a round-ended band `width` wide along the (simplified) points,
 * as one closed fill path. Sides are smoothed like the pencil; the ends are half circles.
 */
export function brushCmds(raw: Point[], width: number, tol: number): Cmd[] {
  const pts = simplify(raw, tol)
  const r = width / 2
  if (pts.length < 2 || Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) < 1e-6 && pts.length === 2) {
    const c = pts[0]
    return ovalCmds({ x: c.x - r, y: c.y - r }, { x: c.x + r, y: c.y + r })
  }
  // normal at each point: averaged from its neighbouring segments
  const normal = (i: number) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len }
  }
  const left = pts.map((p, i) => ({ x: p.x + normal(i).x * r, y: p.y + normal(i).y * r }))
  const right = pts.map((p, i) => ({ x: p.x - normal(i).x * r, y: p.y - normal(i).y * r })).reverse()
  const side = (s: Point[], cmds: Cmd[]) => {
    for (let i = 1; i < s.length - 1; i++) cmds.push(['Q', s[i].x, s[i].y, (s[i].x + s[i + 1].x) / 2, (s[i].y + s[i + 1].y) / 2])
    cmds.push(['L', s[s.length - 1].x, s[s.length - 1].y])
  }
  // half circle from `a` round `c` to the opposite point, bulging away from the stroke
  const cap = (c: Point, a: Point, out: Point, cmds: Cmd[]) => {
    const k = 0.5522847498
    const tip = { x: c.x + out.x * r, y: c.y + out.y * r }
    const b = { x: 2 * c.x - a.x, y: 2 * c.y - a.y }
    cmds.push(['C', a.x + out.x * r * k, a.y + out.y * r * k, tip.x + (a.x - c.x) * k, tip.y + (a.y - c.y) * k, tip.x, tip.y])
    cmds.push(['C', tip.x + (b.x - c.x) * k, tip.y + (b.y - c.y) * k, b.x + out.x * r * k, b.y + out.y * r * k, b.x, b.y])
  }
  const dir = (a: Point, b: Point) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return { x: (b.x - a.x) / len, y: (b.y - a.y) / len }
  }
  const n = pts.length - 1
  const cmds: Cmd[] = [['M', left[0].x, left[0].y]]
  side(left, cmds)
  cap(pts[n], left[n], dir(pts[n - 1], pts[n]), cmds)
  side(right, cmds)
  cap(pts[0], right[n], dir(pts[1], pts[0]), cmds)
  cmds.push(['Z'])
  return cmds
}

const end = (c: Cmd): Point | null => (c[0] === 'Z' ? null : { x: c[c.length - 2] as number, y: c[c.length - 1] as number })
/** For a closed path whose last segment ends back on its start point, the index of that segment. */
const closingTwin = (cmds: Cmd[]) => {
  const last = cmds.length - 2, m = end(cmds[0]), e = cmds.at(-1)?.[0] === 'Z' ? end(cmds[last]) : null
  return m && e && last > 0 && Math.hypot(m.x - e.x, m.y - e.y) < 1e-6 ? last : -1
}

/** The anchor points of a path (segment ends), with the command index each belongs to. */
export function anchorPoints(cmds: Cmd[]): { i: number; p: Point }[] {
  const twin = closingTwin(cmds)
  return cmds.flatMap((c, i) => {
    const p = end(c)
    return p && i !== twin ? [{ i, p }] : []
  })
}

/** Moves anchor `i` by (dx, dy), carrying the curve handles on either side of it, as the Subselection tool does. */
export function moveAnchor(cmds: Cmd[], i: number, dx: number, dy: number): Cmd[] {
  const twin = closingTwin(cmds)
  const moved = new Set([i])
  if (i === 0 && twin >= 0) moved.add(twin)
  const out = cmds.map((c) => [...c] as (string | number)[])
  const shift = (j: number, k: number) => ((out[j][k] = (out[j][k] as number) + dx), (out[j][k + 1] = (out[j][k + 1] as number) + dy))
  for (const j of moved) {
    const c = out[j]
    shift(j, c.length - 2) // the point itself
    if (c[0] === 'C') shift(j, 3) // its incoming handle
    if (j !== twin && out[j + 1]?.[0] === 'C') shift(j + 1, 1) // its outgoing handle (the start point's covers the twin)
  }
  return out as Cmd[]
}

const close = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05
/** Where each command starts: the previous command's end (or the subpath's start for a closing Z). */
function starts(cmds: Cmd[]): (Point | null)[] {
  let at: Point | null = null, sub: Point | null = null
  return cmds.map((c) => {
    const from = at
    if (c[0] === 'M') sub = { x: c[1], y: c[2] }
    at = c[0] === 'Z' ? sub : { x: c[c.length - 2] as number, y: c[c.length - 1] as number }
    return c[0] === 'M' ? null : from
  })
}
export function pointOn(from: Point, c: Cmd, t: number): Point {
  const u = 1 - t
  if (c[0] === 'Q') return { x: u * u * from.x + 2 * u * t * c[1] + t * t * c[3], y: u * u * from.y + 2 * u * t * c[2] + t * t * c[4] }
  if (c[0] === 'C')
    return {
      x: u * u * u * from.x + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5],
      y: u * u * u * from.y + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6],
    }
  const to = c[0] === 'Z' ? from : { x: c[1] as number, y: c[2] as number }
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}
/** The drawing command of `cmds` passing closest to `pt`. */
export function nearestCmd(cmds: Cmd[], pt: Point): number {
  const from = starts(cmds)
  let best = -1, bestD = Infinity
  cmds.forEach((c, i) => {
    const f = from[i]
    if (!f || c[0] === 'Z') return
    for (let k = 0; k <= 8; k++) {
      const p = pointOn(f, c, k / 8)
      const d = Math.hypot(p.x - pt.x, p.y - pt.y)
      if (d < bestD) (bestD = d), (best = i)
    }
  })
  return best
}

/** Moves every anchor sitting at `at`, in all of `paths`, by (dx, dy): dragging a shared corner with the Arrow tool. */
export function moveVertex<P extends { cmds: Cmd[] }>(paths: P[], at: Point, dx: number, dy: number): P[] {
  return paths.map((p) => {
    let cmds = p.cmds
    for (const a of anchorPoints(p.cmds)) if (close(a.p, at)) cmds = moveAnchor(cmds, a.i, dx, dy)
    return cmds === p.cmds ? p : { ...p, cmds }
  })
}

/**
 * Bends segment `i` of path `id` so it passes through `to` (it was grabbed at `from`), as dragging
 * a line with the Arrow tool does. Fills bordered by that segment get the same curve.
 */
export function bendSegment<P extends { id: string; cmds: Cmd[] }>(paths: P[], id: string, i: number, from: Point, to: Point): P[] {
  const path = paths.find((p) => p.id === id)!
  const c = path.cmds[i], p0 = starts(path.cmds)[i]!
  const p2 = { x: c[c.length - 2] as number, y: c[c.length - 1] as number }
  const bent: Cmd =
    c[0] === 'C'
      ? ['C', c[1] + (to.x - from.x) * 4 / 3, c[2] + (to.y - from.y) * 4 / 3, c[3] + (to.x - from.x) * 4 / 3, c[4] + (to.y - from.y) * 4 / 3, c[5], c[6]]
      : ['Q', 2 * to.x - (p0.x + p2.x) / 2, 2 * to.y - (p0.y + p2.y) / 2, p2.x, p2.y]
  const reversed = (b: Cmd, end: Point): Cmd => (b[0] === 'C' ? ['C', b[3], b[4], b[1], b[2], end.x, end.y] : ['Q', b[1] as number, b[2] as number, end.x, end.y])
  return paths.map((p) => {
    if (p === path) return { ...p, cmds: p.cmds.map((x, j) => (j === i ? bent : x)) }
    // make implicit closing sides explicit so they can be matched
    const cmds: Cmd[] = []
    let sub: Point | null = null, at: Point | null = null
    for (const x of p.cmds) {
      if (x[0] === 'M') sub = { x: x[1], y: x[2] }
      if (x[0] === 'Z' && sub && at && !close(sub, at)) cmds.push(['L', sub.x, sub.y])
      cmds.push(x)
      at = x[0] === 'Z' ? sub : { x: x[x.length - 2] as number, y: x[x.length - 1] as number }
    }
    const st = starts(cmds)
    let hit = false
    const out = cmds.map((x, j): Cmd => {
      const s = st[j]
      if (!s || x[0] === 'Z' || x[0] !== c[0] && !(x[0] === 'L' && c[0] === 'L')) return x
      const e = { x: x[x.length - 2] as number, y: x[x.length - 1] as number }
      if (close(s, p0) && close(e, p2)) return (hit = true), bent
      if (close(s, p2) && close(e, p0)) return (hit = true), reversed(bent, p0)
      return x
    })
    return hit ? { ...p, cmds: out } : p
  })
}
