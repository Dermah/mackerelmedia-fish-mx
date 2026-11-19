// Shape tweens: one keyframe's raw drawing morphs into the next one's. Paths pair up in order (fills
// with fills, lines with lines); each outline is cut into the same number of cubic pieces as its partner
// and turned to the starting point and direction that move least, then every point slides across.
// A path with no partner shrinks away to (or grows out of) its own centre.
import { cubic } from './geom'
import { isGradient, type Fill } from './fill'
import type { Cmd, Path, Point } from './model'

type Ring = { segs: Point[][]; closed: boolean } // cubic pieces [p0, c1, c2, p3], end to end

function rings(cmds: Cmd[]): Ring[] {
  const out: Ring[] = []
  let at: Point = { x: 0, y: 0 }, start = at, cur: Ring | null = null
  for (const c of cmds) {
    if (c[0] === 'M') {
      at = start = { x: c[1], y: c[2] }
      out.push((cur = { segs: [], closed: false }))
    } else if (c[0] === 'Z') {
      if (cur && Math.hypot(at.x - start.x, at.y - start.y) > 1e-6) cur.segs.push(cubic(at, ['L', start.x, start.y]))
      if (cur) cur.closed = true
      at = start
    } else if (cur) {
      cur.segs.push(cubic(at, c))
      at = { x: c[c.length - 2] as number, y: c[c.length - 1] as number }
    }
  }
  return out.filter((r) => r.segs.length)
}

const lerpP = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
function halve(s: Point[]): [Point[], Point[]] {
  const [a, b, c] = [lerpP(s[0], s[1], 0.5), lerpP(s[1], s[2], 0.5), lerpP(s[2], s[3], 0.5)]
  const [d, e] = [lerpP(a, b, 0.5), lerpP(b, c, 0.5)], m = lerpP(d, e, 0.5)
  return [[s[0], a, d, m], [m, e, c, s[3]]]
}
/** Splits the longest pieces until there are `n`. */
function grow(segs: Point[][], n: number): Point[][] {
  const out = [...segs]
  while (out.length < n) {
    let i = 0, best = -1
    out.forEach((s, j) => {
      const len = Math.hypot(s[3].x - s[0].x, s[3].y - s[0].y) + Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y) + Math.hypot(s[3].x - s[2].x, s[3].y - s[2].y)
      if (len > best) (best = len), (i = j)
    })
    out.splice(i, 1, ...halve(out[i]))
  }
  return out
}
const reverse = (segs: Point[][]) => [...segs].reverse().map((s) => [s[3], s[2], s[1], s[0]])
/** `b` turned (if closed) and maybe reversed so its anchors sit nearest `a`'s, piece for piece. */
function align(a: Point[][], b: Point[][], closed: boolean, pins: [number, Point][] = []): Point[][] {
  let best = b, bestCost = Infinity
  for (const dir of [b, reverse(b)])
    for (let k = 0; k < (closed ? dir.length : 1); k++) {
      const turned = [...dir.slice(k), ...dir.slice(0, k)]
      // shape hints outweigh everything: piece i must start at its hint's place on the end shape
      let cost = pins.reduce((n, [i, p]) => n + 1e6 * ((turned[i][0].x - p.x) ** 2 + (turned[i][0].y - p.y) ** 2), 0)
      for (let i = 0; i < a.length && cost < bestCost; i++) cost += (a[i][0].x - turned[i][0].x) ** 2 + (a[i][0].y - turned[i][0].y) ** 2
      if (cost < bestCost) (bestCost = cost), (best = turned)
    }
  return best
}
const centre = (r: Ring): Point => {
  const pts = r.segs.map((s) => s[0])
  return { x: pts.reduce((n, p) => n + p.x, 0) / pts.length, y: pts.reduce((n, p) => n + p.y, 0) / pts.length }
}
const collapsed = (r: Ring): Ring => {
  const c = centre(r)
  return { ...r, segs: r.segs.map(() => [c, c, c, c]) }
}

/** Two outlines made ready to blend: the same pieces in the same order. */
const nearest = (segs: Point[][], p: Point) => {
  let best = 0, d = Infinity
  segs.forEach((s, i) => {
    const e = Math.hypot(s[0].x - p.x, s[0].y - p.y)
    if (e < d) (d = e), (best = i)
  })
  return { i: best, d }
}
/** Hint pairs (start point, end point) belonging to ring `r` of `a`: those nearest it of all the rings. */
const pinsFor = (a: Ring[], r: number, segs: Point[][], hints: [Point, Point][]): [number, Point][] =>
  hints.filter(([p]) => a.every((o, j) => nearest(o.segs, p).d >= nearest(a[r].segs, p).d || j === r)).map(([p, q]) => [nearest(segs, p).i, q])

// Pinning: with two or more hints on a closed outline, both outlines are cut at the hints and each stretch
// between neighbouring hints blends into its partner, so every hint lands where it should.
const at3 = (s: Point[], t: number) => {
  const u = 1 - t
  return { x: u * u * u * s[0].x + 3 * u * u * t * s[1].x + 3 * u * t * t * s[2].x + t * t * t * s[3].x, y: u * u * u * s[0].y + 3 * u * u * t * s[1].y + 3 * u * t * t * s[2].y + t * t * t * s[3].y }
}
function splitAt(s: Point[], t: number): [Point[], Point[]] {
  const [a, b, c] = [lerpP(s[0], s[1], t), lerpP(s[1], s[2], t), lerpP(s[2], s[3], t)]
  const [d, e] = [lerpP(a, b, t), lerpP(b, c, t)], m = lerpP(d, e, t)
  return [[s[0], a, d, m], [m, e, c, s[3]]]
}
/** Where on the outline a point is nearest: piece index plus how far along it (0 to 1), as one number. */
function locate(segs: Point[][], p: Point): number {
  let best = 0, d = Infinity
  segs.forEach((s, i) => {
    for (let k = 0; k <= 32; k++) {
      const q = at3(s, k / 32), e = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
      if (e < d) (d = e), (best = i + k / 32)
    }
  })
  return best
}
/** The outline cut at the given places (ascending), as stretches starting at the first cut and going round. */
function cutRing(segs: Point[][], cuts: number[]): Point[][][] {
  const n = segs.length, pieces: { seg: Point[]; start: boolean }[] = []
  const snapped = cuts.map((c) => (c % 1 < 1e-3 ? Math.floor(c) : c % 1 > 1 - 1e-3 ? Math.ceil(c) % n : c))
  segs.forEach((seg, i) => {
    const ts = snapped.filter((c) => c >= i && c < i + 1).map((c) => c - i).sort((x, y) => x - y)
    let rest = seg, done = 0, start = ts[0] === 0
    for (const t of ts.filter((t) => t > 0)) {
      const [l, r] = splitAt(rest, (t - done) / (1 - done))
      pieces.push({ seg: l, start }), (rest = r), (done = t), (start = true)
    }
    pieces.push({ seg: rest, start })
  })
  const first = pieces.findIndex((p) => p.start)
  const turned = [...pieces.slice(first), ...pieces.slice(0, first)], out: Point[][][] = []
  for (const p of turned) p.start || !out.length ? out.push([p.seg]) : out.at(-1)!.push(p.seg)
  return out
}
/** Both outlines cut at their hints and matched stretch by stretch, or null to fall back to turning. */
function pinned(p: Ring, q: Ring, hints: [Point, Point][]): [Point[][], Point[][]] | null {
  if (hints.length < 2 || !p.closed || !q.closed) return null
  const order = hints.map((h) => ({ h, at: locate(p.segs, h[0]) })).sort((x, y) => x.at - y.at)
  // in order going round (one wrap-around allowed)
  const turns = (xs: number[]) => xs.filter((x, i) => x < xs[(i + xs.length - 1) % xs.length]).length <= 1
  let qs = q.segs, bAt = order.map((o) => locate(qs, o.h[1]))
  if (!turns(bAt)) (qs = reverse(qs)), (bAt = order.map((o) => locate(qs, o.h[1])))
  if (!turns(bAt)) return null // the hints are crossed: no consistent order
  const arcsA = cutRing(p.segs, order.map((o) => o.at))
  // B's cuts in A's hint order, rotated to start at the first hint
  const arcsB = cutRing(qs, [...bAt].sort((x, y) => x - y))
  const firstB = [...bAt].sort((x, y) => x - y).indexOf(bAt[0])
  const B = [...arcsB.slice(firstB), ...arcsB.slice(0, firstB)]
  if (arcsA.length !== B.length) return null
  const A2: Point[][] = [], B2: Point[][] = []
  arcsA.forEach((arc, j) => {
    const k = Math.max(arc.length, B[j].length, 4)
    A2.push(...grow(arc, k)), B2.push(...grow(B[j], k))
  })
  return [A2, B2]
}
const hintsFor = (a: Ring[], r: number, hints: [Point, Point][]) =>
  hints.filter(([p]) => a.every((o, j) => j === r || nearest(o.segs, p).d >= nearest(a[r].segs, p).d))

function match(a: Ring[], b: Ring[], hints: [Point, Point][] = []): [Ring[], Ring[]] {
  const n = Math.max(a.length, b.length), A: Ring[] = [], B: Ring[] = []
  for (let i = 0; i < n; i++) {
    const p = a[i] ?? collapsed(b[i]), q = b[i] ?? collapsed(a[i])
    const pin = a[i] && b[i] ? pinned(p, q, hintsFor(a, i, hints)) : null
    if (pin) {
      A.push({ segs: pin[0], closed: true }), B.push({ segs: pin[1], closed: true })
      continue
    }
    const k = Math.max(p.segs.length, q.segs.length, 16) // enough points along both that the least-movement turn is clear
    const ps = grow(p.segs, k)
    A.push({ segs: ps, closed: p.closed })
    B.push({ segs: align(ps, grow(q.segs, k), p.closed && q.closed, a[i] ? pinsFor(a, i, ps, hints) : []), closed: q.closed })
  }
  return [A, B]
}

// colours with alpha are '#rrggbbaa'; without, alpha is ff
const hex = (c: string) => [1, 3, 5, 7].map((i) => (c.length > i ? parseInt(c.slice(i, i + 2), 16) : 255))
const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)
export function lerpColor(a: string, b: string, t: number) {
  if (!isHex(a) || !isHex(b)) return t < 0.5 ? a : b
  const p = hex(a), q = hex(b)
  const out = p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0'))
  return '#' + (out[3] === 'ff' ? out.slice(0, 3) : out).join('')
}
function lerpFill(a: Fill, b: Fill, t: number): Fill {
  if (typeof a === 'object' && a.kind === 'bitmap') return t < 0.5 || typeof b !== 'object' || b.kind !== 'bitmap' ? a : b // bitmap fills switch over midway
  if (typeof b === 'object' && b.kind === 'bitmap') return t < 0.5 ? a : b
  if (!isGradient(a) && !isGradient(b)) return lerpColor(a, b, t)
  if (isGradient(a) && isGradient(b) && a.kind === b.kind && a.stops.length === b.stops.length)
    return {
      ...a,
      stops: a.stops.map((s, i) => ({ at: s.at + (b.stops[i].at - s.at) * t, color: lerpColor(s.color, b.stops[i].color, t) })),
      matrix: a.matrix.map((v, i) => v + (b.matrix[i] - v) * t) as typeof a.matrix,
    }
  return t < 0.5 ? a : b
}

const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) < 0.05
/**
 * Lines that meet end to end, joined into one outline each (a rectangle's four sides become one loop),
 * so they morph as a whole. Each outline keeps the first line's colour and width.
 */
function chains(lines: Path[]): { path: Path; rings: Ring[] }[] {
  const out = lines.map((p) => ({ path: p, rings: rings(p.cmds) }))
  const open = out.flatMap((c) => c.rings.filter((r) => !r.closed).map((r) => ({ c, r })))
  const loose = out.map((c) => ({ path: c.path, rings: c.rings.filter((r) => r.closed) })).filter((c) => c.rings.length)
  const joined: { path: Path; ring: Ring }[] = open.map(({ c, r }) => ({ path: c.path, ring: r }))
  for (let again = true; again; ) {
    again = false
    for (let i = 0; i < joined.length && !again; i++)
      for (let j = 0; j < joined.length && !again; j++) {
        if (i === j || joined[i].ring.closed || joined[j].ring.closed) continue
        const a = joined[i].ring.segs, b = joined[j].ring.segs
        const aEnd = a.at(-1)![3], bStart = b[0][0], bEnd = b.at(-1)![3]
        const tail = near(aEnd, bStart) ? b : near(aEnd, bEnd) ? reverse(b) : null
        if (!tail) continue
        const segs = [...a, ...tail]
        joined[i] = { path: joined[i].path, ring: { segs, closed: near(segs[0][0], segs.at(-1)![3]) } }
        joined.splice(j, 1)
        again = true
      }
  }
  return [...loose, ...joined.map((j) => ({ path: j.path, rings: [j.ring] }))]
}

export type Morph = { from: Path; to: Path; a: Ring[]; b: Ring[] }
/** Pairs and matches two keyframes' paths once; `morphAt` then blends them for any frame cheaply. */
export function prepareMorph(from: Path[], to: Path[], hints: [Point, Point][] = []): Morph[] {
  const out: Morph[] = []
  for (const kind of ['fill', 'stroke'] as const) {
    const pick = (list: Path[]) => {
      const mine = list.filter((p) => (kind === 'fill' ? p.fill : p.stroke && !p.fill))
      return kind === 'fill' ? mine.map((p) => ({ path: p, rings: rings(p.cmds) })) : chains(mine)
    }
    const A = pick(from).filter((c) => c.rings.length), B = pick(to).filter((c) => c.rings.length)
    for (let i = 0; i < Math.max(A.length, B.length); i++) {
      const ra = A[i]?.rings, rb = B[i]?.rings
      const [a, b] = match(ra ?? rb!.map(collapsed), rb ?? ra!.map(collapsed), hints)
      out.push({ from: (A[i] ?? B[i]).path, to: (B[i] ?? A[i]).path, a, b })
    }
  }
  return out
}

/**
 * Distributive blend: midway the outline is smoothed through its points (Catmull-Rom), so corners round
 * off and come back by the end, as Flash's default blend looked. Angular keeps corners and straight edges.
 */
function smooth(segs: Point[][], closed: boolean, w: number): Point[][] {
  const n = segs.length, P = (i: number) => (closed ? segs[(i + n) % n][0] : i >= n ? segs[n - 1][3] : segs[Math.max(0, i)][0])
  const tan = (i: number) => { const a = P(i - 1), b = P(i + 1); return { x: (b.x - a.x) / 6, y: (b.y - a.y) / 6 } }
  return segs.map((s, i) => {
    const t0 = tan(i), t1 = tan(i + 1)
    const c1 = { x: s[0].x + t0.x, y: s[0].y + t0.y }, c2 = { x: s[3].x - t1.x, y: s[3].y - t1.y }
    return [s[0], lerpP(s[1], c1, w), lerpP(s[2], c2, w), s[3]]
  })
}

/** The morph at `t` (0 to 1) as paths. */
export function morphAt(morphs: Morph[], t: number, blend: 'distributive' | 'angular' = 'distributive'): Path[] {
  const w = blend === 'distributive' ? 4 * t * (1 - t) : 0
  return morphs.map(({ from, to, a, b }) => {
    const cmds: Cmd[] = []
    a.forEach((ring, r) => {
      const raw = ring.segs.map((s, i) => s.map((p, j) => lerpP(p, b[r].segs[i][j], t)))
      const segs = w ? smooth(raw, ring.closed && b[r].closed, w) : raw
      cmds.push(['M', segs[0][0].x, segs[0][0].y])
      for (const s of segs) cmds.push(['C', s[1].x, s[1].y, s[2].x, s[2].y, s[3].x, s[3].y])
      if (ring.closed || b[r].closed) cmds.push(['Z'])
    })
    const path: Path = { id: from.id, cmds }
    if (from.fill && to.fill) path.fill = lerpFill(from.fill, to.fill, t)
    if (from.stroke && to.stroke) path.stroke = { color: lerpColor(from.stroke.color, to.stroke.color, t), width: from.stroke.width + (to.stroke.width - from.stroke.width) * t }
    return path
  })
}
