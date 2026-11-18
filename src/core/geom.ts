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

/** A drawing command starting at `from` as cubic control points (Z and L as straight cubics). */
export function cubic(from: Point, c: Cmd): Point[] {
  const e = pointOn(from, c, 1)
  if (c[0] === 'C') return [from, { x: c[1], y: c[2] }, { x: c[3], y: c[4] }, e]
  const q = c[0] === 'Q' ? { x: c[1], y: c[2] } : { x: (from.x + e.x) / 2, y: (from.y + e.y) / 2 }
  return [from, { x: from.x + (2 / 3) * (q.x - from.x), y: from.y + (2 / 3) * (q.y - from.y) }, { x: e.x + (2 / 3) * (q.x - e.x), y: e.y + (2 / 3) * (q.y - e.y) }, e]
}
/** The part of cubic P between parameters a and b (reversed if a > b), as a C command. */
function subCubic(P: Point[], a: number, b: number): Cmd {
  const lerp = (u: Point, v: Point, t: number) => ({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t })
  const split = (Q: Point[], t: number) => { // de Casteljau: [first part, second part]
    const [a1, b1, c1] = [lerp(Q[0], Q[1], t), lerp(Q[1], Q[2], t), lerp(Q[2], Q[3], t)]
    const [a2, b2] = [lerp(a1, b1, t), lerp(b1, c1, t)], m = lerp(a2, b2, t)
    return [[Q[0], a1, a2, m], [m, b2, c1, Q[3]]]
  }
  const [lo, hi] = a < b ? [a, b] : [b, a]
  let Q = split(P, hi)[0]
  if (hi > 0) Q = split(Q, lo / hi)[1]
  if (a > b) Q = [Q[3], Q[2], Q[1], Q[0]]
  return ['C', Q[1].x, Q[1].y, Q[2].x, Q[2].y, Q[3].x, Q[3].y]
}
/** The parameter of the point on command `c` (from `from`) nearest to `q`, and its distance. */
function paramOn(from: Point, c: Cmd, q: Point): { t: number; d: number } {
  const dist = (t: number) => {
    const o = pointOn(from, c, t)
    return Math.hypot(o.x - q.x, o.y - q.y)
  }
  let t = 0, d = Infinity
  for (let k = 0; k <= 64; k++) if (dist(k / 64) < d) (d = dist(k / 64)), (t = k / 64)
  for (let h = 1 / 128; h > 1e-5; h /= 2)
    for (const u of [Math.max(0, t - h), Math.min(1, t + h)]) if (dist(u) < d) (d = dist(u)), (t = u)
  return { t, d }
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
  // where on the old segment a point lies (its parameter), or -1 if it's off the segment
  const onSeg = (q: Point) => {
    const n = paramOn(p0, c, q)
    return n.d < 0.3 ? n.t : -1
  }
  const piece = (a: number, b: number) => subCubic(cubic(p0, bent), a, b)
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
    const out = cmds.flatMap((x, j): Cmd[] => {
      const s = st[j]
      if (!s || x[0] === 'Z') return [x]
      const e = { x: x[x.length - 2] as number, y: x[x.length - 1] as number }
      if (close(s, p0) && close(e, p2)) return (hit = true), [bent]
      if (close(s, p2) && close(e, p0)) return (hit = true), [reversed(bent, p0)]
      // an edge lying along part of the segment (a fill split by a curved cut, or a bucket fill inset from its lines)
      const ts = onSeg(s), te = onSeg(e)
      if (ts >= 0 && te >= 0) {
        for (let k = 1; k < 8; k++) if (onSeg(pointOn(s, x, k / 8)) < 0) return [x]
        return (hit = true), [piece(ts, te)]
      }
      // an edge running past both ends of the segment (the line was split where the fill wasn't): bend its middle
      const a = paramOn(s, x, p0), b = paramOn(s, x, p2), m = paramOn(s, x, pointOn(p0, c, 0.5))
      const [lo, hi] = a.t < b.t ? [a.t, b.t] : [b.t, a.t]
      if (a.d > 0.3 || b.d > 0.3 || m.d > 0.3 || m.t <= lo || m.t >= hi) return [x]
      const X = cubic(s, x)
      hit = true
      return [...(lo > 1e-3 ? [subCubic(X, 0, lo)] : []), a.t < b.t ? bent : reversed(bent, p0), ...(hi < 1 - 1e-3 ? [subCubic(X, hi, 1)] : [])]
    })
    return hit ? { ...p, cmds: out } : p
  })
}

/** Straighten: each curve that bows out less than a quarter of its length becomes a straight line. */
export function straightenCmds(cmds: Cmd[]): Cmd[] {
  let at: Point | null = null, sub: Point | null = null
  return cmds.map((c): Cmd => {
    const from = at
    if (c[0] === 'M') sub = { x: c[1], y: c[2] }
    at = c[0] === 'Z' ? sub : end(c)
    if (!from || (c[0] !== 'Q' && c[0] !== 'C')) return c
    const e = end(c)!, len = Math.hypot(e.x - from.x, e.y - from.y) || 1
    const off = (x: number, y: number) => Math.abs((e.x - from.x) * (y - from.y) - (e.y - from.y) * (x - from.x)) / len
    // how far the curve itself strays from the chord, from its control points' distances
    const bulge = c[0] === 'Q' ? off(c[1], c[2]) / 2 : 0.75 * Math.max(off(c[1], c[2]), off(c[3], c[4]))
    return bulge < len / 4 ? ['L', e.x, e.y] : c
  })
}

/**
 * Smooth: each anchor that `around` gives two neighbours gets a smooth curve through it, its handles
 * along the line between those neighbours (a Catmull-Rom curve). Neighbours are worked out across all
 * the paths being smoothed, so lines that meet end to end smooth through the join, and a fill and the
 * lines along its edge come out the same. Anchors with no pair (line ends, junctions) stay corners.
 */
export function smoothCmds(cmds: Cmd[], around: (p: Point) => [Point, Point] | null): Cmd[] {
  const out: Cmd[] = []
  for (const sub of subpaths(cmds)) {
    const { start, segs, closed } = sub
    const n = segs.length
    // anchor j sits between segs[j - 1] (in) and segs[j] (out); an open path's ends have only one
    for (let j = 0; j <= (closed ? n - 1 : n); j++) {
      const into = closed ? segs[(j - 1 + n) % n] : segs[j - 1], from = segs[j]
      const p = from ? from.a : into.b
      const nb = around(p)
      if (!nb) continue
      let tx = nb[1].x - nb[0].x, ty = nb[1].y - nb[0].y
      const prev = into ? into.a : null, next = from ? from.b : null
      const dir = prev && next ? { x: next.x - prev.x, y: next.y - prev.y } : next ? { x: next.x - p.x, y: next.y - p.y } : { x: p.x - prev!.x, y: p.y - prev!.y }
      if (tx * dir.x + ty * dir.y < 0) (tx = -tx), (ty = -ty)
      const tl = Math.hypot(tx, ty) || 1
      if (into) {
        const l = Math.hypot(p.x - into.a.x, p.y - into.a.y) / 3
        into.c2 = { x: p.x - (tx / tl) * l, y: p.y - (ty / tl) * l }
      }
      if (from) {
        const l = Math.hypot(from.b.x - p.x, from.b.y - p.y) / 3
        from.c1 = { x: p.x + (tx / tl) * l, y: p.y + (ty / tl) * l }
      }
    }
    out.push(['M', start.x, start.y], ...segs.map((s): Cmd => ['C', s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.b.x, s.b.y]))
    if (closed) out.push(['Z'])
  }
  return out
}

type Seg = { a: Point; c1: Point; c2: Point; b: Point }
/** Splits a path into subpaths of cubic segments, with any implicit closing side made explicit. */
function subpaths(cmds: Cmd[]): { start: Point; segs: Seg[]; closed: boolean }[] {
  const third = (p: Point, q: Point) => ({ x: p.x + (q.x - p.x) / 3, y: p.y + (q.y - p.y) / 3 })
  const line = (a: Point, b: Point): Seg => ({ a, c1: third(a, b), c2: third(b, a), b })
  const out: { start: Point; segs: Seg[]; closed: boolean }[] = []
  let at: Point = { x: 0, y: 0 }
  for (const c of cmds) {
    if (c[0] === 'M') {
      at = { x: c[1], y: c[2] }
      out.push({ start: at, segs: [], closed: false })
      continue
    }
    const cur = out.at(-1)
    if (!cur) continue
    if (c[0] === 'Z') {
      if (Math.hypot(at.x - cur.start.x, at.y - cur.start.y) > 1e-6) cur.segs.push(line(at, cur.start))
      cur.closed = true
      at = cur.start
      continue
    }
    const b = end(c)!
    if (c[0] === 'L') cur.segs.push(line(at, b))
    else if (c[0] === 'Q') cur.segs.push({ a: at, c1: third(at, { x: 2 * c[1] - at.x, y: 2 * c[2] - at.y }), c2: third(b, { x: 2 * c[1] - b.x, y: 2 * c[2] - b.y }), b })
    else cur.segs.push({ a: at, c1: { x: c[1], y: c[2] }, c2: { x: c[3], y: c[4] }, b })
    at = b
  }
  return out.filter((s) => s.segs.length)
}

/** For Smooth: each anchor's neighbours across all of `paths`, when it has exactly two. */
export function neighbours(paths: Cmd[][]): (p: Point) => [Point, Point] | null {
  const key = (p: Point) => `${Math.round(p.x * 20)},${Math.round(p.y * 20)}`
  const map = new Map<string, Map<string, Point>>()
  const link = (a: Point, b: Point) => {
    if (!map.has(key(a))) map.set(key(a), new Map())
    map.get(key(a))!.set(key(b), b)
  }
  for (const cmds of paths) for (const sub of subpaths(cmds)) for (const s of sub.segs) link(s.a, s.b), link(s.b, s.a)
  return (p) => {
    const nb = [...(map.get(key(p))?.values() ?? [])]
    return nb.length === 2 ? [nb[0], nb[1]] : null
  }
}
