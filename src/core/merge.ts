// Flash-style "merge drawing" for raw shapes: new fills cut or join the fills beneath them and
// erase the lines they cover, lines split each other (and fills) where they cross, and lines
// break at corners so each side can be selected on its own. Geometry comes from paper.js, used
// only as a maths library here: the document stays plain Path objects.
import paper from 'paper/dist/paper-core'
import { brushCmds, pointOn } from './geom'
import { newId, type Cmd, type Path, type Point } from './model'
import type { Fill } from './fill'

paper.setup(new paper.Size(1, 1))
type Item = paper.PathItem

const r3 = (v: number) => Math.round(v * 1000) / 1000
const svg = (cmds: Cmd[]) => cmds.map((c) => c[0] + c.slice(1).map((v) => r3(v as number)).join(' ')).join('')
const toPaper = (cmds: Cmd[]): Item => new paper.CompoundPath({ pathData: svg(cmds), insert: false }).reduce({ insert: false }) as Item

/** paper.js geometry back to path commands (absolute M / L / C / Z). */
function toCmds(item: Item): Cmd[] {
  const out: Cmd[] = []
  const parts = item instanceof paper.CompoundPath ? (item.children as paper.Path[]) : [item as paper.Path]
  for (const p of parts) {
    if (!p.segments.length) continue
    const s0 = p.firstSegment.point
    out.push(['M', r3(s0.x), r3(s0.y)])
    for (const c of p.curves) {
      const a = c.point1, b = c.point2
      if (c.length < 1e-3) continue // splitting can leave zero-length pieces
      if (c.isStraight()) out.push(['L', r3(b.x), r3(b.y)])
      else {
        const h1 = a.add(c.handle1), h2 = b.add(c.handle2)
        out.push(['C', r3(h1.x), r3(h1.y), r3(h2.x), r3(h2.y), r3(b.x), r3(b.y)])
      }
    }
    if (p.closed) out.push(['Z'])
  }
  return out
}

const empty = (item: Item | null) => !item || (item instanceof paper.CompoundPath ? !item.children.length : !(item as paper.Path).segments.length)
const area = (item: Item) => Math.abs((item as paper.Path).area)

/**
 * Splits a fill's geometry into separate pieces: each outer outline with the holes inside it.
 * Which contours are holes is decided by nesting, not by direction.
 */
function pieces(item: Item): Item[] {
  if (!(item instanceof paper.CompoundPath) || item.children.length < 2) return empty(item) ? [] : [item]
  const kids = (item.children as paper.Path[]).filter((k) => k.segments.length > 1)
  const depth = (k: paper.Path) => kids.filter((o) => o !== k && o.contains(k.interiorPoint) && area(o) > area(k)).length
  const outers = kids.filter((k) => depth(k) % 2 === 0)
  return outers.map((o) => {
    // a hole belongs to the smallest outline around it that is bigger than it
    const holes = kids.filter((k) => depth(k) % 2 === 1 && area(o) > area(k) && o.contains(k.interiorPoint) &&
      !outers.some((x) => x !== o && area(x) > area(k) && area(x) < area(o) && x.contains(k.interiorPoint)))
    // even-odd, like our renderer: the holes' winding direction varies with how they were made
    return new paper.CompoundPath({ children: [o.clone({ insert: false }), ...holes.map((h) => h.clone({ insert: false }))], fillRule: 'evenodd', insert: false }) as Item
  })
}

/** Separate open or closed curves of a (possibly compound) stroke result. */
const strands = (item: Item): paper.Path[] =>
  (item instanceof paper.CompoundPath ? (item.children as paper.Path[]) : [item as paper.Path]).filter((p) => p.segments.length > 1 && p.length > 1e-3)

const sameFill = (a: Fill, b: Fill) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
const touches = (a: Item, b: Item) => a.bounds.intersects(b.bounds, 0.01)
const overlaps = (a: Item, b: Item) => touches(a, b) && (a.intersects(b) || a.contains(b.interiorPoint) || b.contains(a.interiorPoint))

/** Splits a path at the given offsets along it (and at sharp corners), returning the pieces. */
function splitAt(path: paper.Path, offsets: number[]): paper.Path[] {
  const p = path.clone({ insert: false })
  // sharp corners break a line into separately selectable sides, as in Flash
  for (const s of p.segments) {
    if (!p.closed && (s.isFirst() || s.isLast())) continue
    const inT = s.handleIn.isZero() ? s.point.subtract(s.previous.point) : s.handleIn.multiply(-1)
    const outT = s.handleOut.isZero() ? s.next.point.subtract(s.point) : s.handleOut
    if (!inT.isZero() && !outT.isZero() && Math.abs(inT.getDirectedAngle(outT)) > 25) offsets.push(s.location.offset)
  }
  const L = p.length
  let cuts = [...new Set(offsets.map((o) => r3(o)))].filter((o) => o >= 0 && o <= L)
  if (p.closed) {
    if (!cuts.length) return [p]
    const first = cuts[0]
    p.splitAt(first) // opens the loop at the first cut
    cuts = cuts.slice(1).map((o) => (o - first + L) % L)
  }
  cuts = cuts.filter((o) => o > 1e-3 && o < p.length - 1e-3).sort((a, b) => b - a)
  const out: paper.Path[] = []
  for (const o of cuts) {
    const rest = p.splitAt(o)
    if (rest) out.push(rest)
  }
  return [p, ...out.reverse()].filter((q) => q.length > 1e-3)
}

const asPath = (base: Path, item: Item, keepId: boolean): Path => ({ ...base, id: keepId ? base.id : newId(), cmds: toCmds(item) })

function addFill(list: Path[], f: Path): Path[] {
  // what the new fill covers; joining a same-colour fill grows F but must not erase that fill's own outline
  const N = toPaper(f.cmds)
  let F = N
  const out: Path[] = []
  for (const p of list) {
    const P = toPaper(p.cmds)
    if (p.fill && sameFill(p.fill, f.fill!) && overlaps(F, P)) {
      F = F.unite(P, { insert: false }) as Item // same colour joins up
      continue
    }
    if (p.fill && touches(N, P)) {
      // a new fill cuts away what it covers of other fills
      out.push(...pieces(P.subtract(N, { insert: false }) as Item).map((q, i) => asPath(p, q, i === 0)))
      continue
    }
    if (p.stroke && touches(N, P)) {
      // and erases the lines beneath it
      out.push(...strands(P.subtract(N, { insert: false, trace: false }) as Item).map((q, i) => asPath(p, q, i === 0)))
      continue
    }
    out.push(p)
  }
  return [...out, { ...f, cmds: toCmds(F) }]
}

/** A hairline band along a stroke, for cutting fills where a line crosses them. */
function band(T: paper.Path, width = 0.02): Item {
  const flat = T.clone({ insert: false })
  flat.flatten(0.25)
  return toPaper(brushCmds(flat.segments.map((s) => ({ x: s.point.x, y: s.point.y })), width, 0))
}

function addStroke(list: Path[], s: Path): Path[] {
  const T = toPaper(s.cmds)
  const tCuts: number[] = []
  const out: Path[] = []
  for (const p of list) {
    const P = toPaper(p.cmds)
    if (!touches(T, P)) {
      out.push(p)
      continue
    }
    if (p.stroke) {
      // lines split each other where they cross
      const own: number[] = []
      for (const x of P.getIntersections(T)) {
        own.push(x.offset)
        tCuts.push(x.intersection.offset)
      }
      out.push(...(own.length ? strands(P).flatMap((q) => splitAt(q, [...own])) : strands(P)).map((q, i) => asPath(p, q, i === 0)))
      continue
    }
    if (p.fill && T instanceof paper.Path && !T.closed && P.getIntersections(T).length >= 2) {
      // a line right across a fill divides it
      const parts = pieces(P.subtract(band(T), { insert: false }) as Item)
      if (parts.length > 1) {
        out.push(...parts.map((q, i) => asPath(p, q, i === 0)))
        continue
      }
    }
    out.push(p)
  }
  const mine = strands(T).flatMap((q) => splitAt(q, [...tCuts]))
  return [...out, ...mine.map((q, i) => asPath(s, q, i === 0))]
}

/**
 * Adds newly drawn raw paths to the existing ones, merging them as Flash does. Fills are placed
 * before lines, so a shape's own outline is never erased by its own fill.
 */
export function mergeAdd(existing: Path[], added: Path[]): Path[] {
  let list = existing
  for (const a of added) if (a.fill) list = addFill(list, a)
  for (const a of added) if (a.stroke && !a.fill) list = addStroke(list, a)
  // fills always sit beneath lines, as in Flash
  return [...list.filter((p) => p.fill), ...list.filter((p) => !p.fill)]
}

/** Removes the area `cmds` from fills and lines (the Eraser). */
export function eraseArea(list: Path[], cmds: Cmd[]): Path[] {
  const A = toPaper(cmds)
  return list.flatMap((p) => {
    const P = toPaper(p.cmds)
    if (!touches(A, P)) return [p]
    const left = p.fill ? pieces(P.subtract(A, { insert: false }) as Item) : strands(P.subtract(A, { insert: false, trace: false }) as Item)
    return left.map((q, i) => asPath(p, q, i === 0))
  })
}

/**
 * The area enclosed by lines around `pt`, for the Paint Bucket: everything except the lines,
 * split into regions; the one under the point, unless it is the open area outside them all.
 */
export function regionAt(list: Path[], pt: Point, gap = 0): Cmd[] | null {
  const lines = list.filter((p) => p.stroke).map((p) => toPaper(p.cmds))
  if (!lines.length) return null
  const all = lines.flatMap(strands)
  if (!all.length) return null
  // Closing gaps: each line end that touches nothing is bridged by a straight wall to the nearest line
  // (or its own other end) within `gap`, as Flash's Close Gaps options do.
  if (gap > 0)
    for (const s of [...all]) {
      if (s.closed) continue
      for (const e of [s.firstSegment.point, s.lastSegment.point]) {
        const others = all.filter((t) => t !== s)
        if (others.some((t) => t.getNearestPoint(e).getDistance(e) < 0.1)) continue // joined to something
        const other = e === s.firstSegment.point ? s.lastSegment.point : s.firstSegment.point
        let to = other.getDistance(e) < gap ? other : null
        for (const t of others) {
          const q = t.getNearestPoint(e)
          if (q.getDistance(e) < (to ? to.getDistance(e) : gap)) to = q
        }
        if (to) all.push(new paper.Path.Line({ from: e, to, insert: false }))
      }
    }
  // walls a little thicker than a hairline so their joins overlap cleanly; the lines drawn on top hide the gap
  let walls: Item = band(all[0], 0.2)
  for (const s of all) walls = walls.unite(band(s, 0.2), { insert: false }) as Item
  const box = walls.bounds.expand(20)
  const room = new paper.Path.Rectangle({ rectangle: box, insert: false })
  const at = new paper.Point(pt.x, pt.y)
  // the smallest piece around the point (containment tests can count a piece's holes as inside)
  const hit = pieces(room.subtract(walls, { insert: false }) as Item)
    .filter((q) => q.contains(at))
    .sort((a, b) => a.bounds.area - b.bounds.area)[0]
  // the piece touching the outer box is outside every line
  if (!hit || hit.bounds.width >= box.width - 1e-3) return null
  return traced(list, hit) ?? toCmds(hit)
}

/**
 * Rebuilds a bucket-filled area from the very line segments around it, so the fill's corners and
 * edges match the lines exactly and follow them when a corner is dragged or a line bent.
 * Null if the edges don't join up into loops (then the slightly inset area is used as it is).
 */
function traced(list: Path[], hit: Item): Cmd[] | null {
  const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05
  const inside = (p: Point) => hit.contains(new paper.Point(p.x, p.y))
  type Seg = { s: Point; e: Point; c: Cmd }
  const segs: Seg[] = []
  for (const l of list) {
    if (!l.stroke) continue
    let at: Point | null = null, sub: Point | null = null
    for (const c0 of l.cmds) {
      if (c0[0] === 'M') { at = sub = { x: c0[1], y: c0[2] }; continue }
      const c: Cmd = c0[0] === 'Z' ? ['L', sub!.x, sub!.y] : c0
      const s = at!, e = { x: c[c.length - 2] as number, y: c[c.length - 1] as number }
      at = e
      if (near(s, e)) continue
      // on the boundary when exactly one side of its middle is in the area (a dangling line has the area on both sides)
      const m = pointOn(s, c, 0.5), a = pointOn(s, c, 0.49), b = pointOn(s, c, 0.51)
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
      const n = { x: (-(b.y - a.y) / len) * 0.3, y: ((b.x - a.x) / len) * 0.3 }
      if (inside({ x: m.x + n.x, y: m.y + n.y }) !== inside({ x: m.x - n.x, y: m.y - n.y })) segs.push({ s, e, c })
    }
  }
  const out: Cmd[] = []
  const rev = (g: Seg): Cmd => (g.c[0] === 'C' ? ['C', g.c[3], g.c[4], g.c[1], g.c[2], g.s.x, g.s.y] : g.c[0] === 'Q' ? ['Q', g.c[1], g.c[2], g.s.x, g.s.y] : ['L', g.s.x, g.s.y])
  while (segs.length) {
    const first = segs.shift()!
    out.push(['M', first.s.x, first.s.y], first.c)
    let at = first.e
    while (!near(at, first.s)) {
      const i = segs.findIndex((g) => near(g.s, at) || near(g.e, at))
      if (i < 0) return null
      const [g] = segs.splice(i, 1)
      out.push(near(g.s, at) ? g.c : rev(g))
      at = near(g.s, at) ? g.e : g.s
    }
    out.push(['Z'])
  }
  // guard against picking up the wrong edges: the traced area must match what was found
  const got = Math.abs((toPaper(out) as paper.PathItem & { area: number }).area), want = Math.abs((hit as paper.PathItem & { area: number }).area)
  return out.length && Math.abs(got - want) < want * 0.05 + 1 ? out : null
}

/** Raw paths connected to `id` through shared end points or a shared border (double-click select). */
export function connected(list: Path[], id: string): Set<string> {
  const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05
  const ends = (p: Path) => {
    const pts: Point[] = []
    for (const c of p.cmds) if (c[0] !== 'Z') pts.push({ x: c[c.length - 2] as number, y: c[c.length - 1] as number })
    return pts
  }
  const geo = new Map(list.map((p) => [p.id, toPaper(p.cmds)]))
  const linked = (a: Path, b: Path) => {
    if (a.stroke && b.stroke) {
      const ea = ends(a), eb = ends(b)
      return [ea[0], ea.at(-1)!].some((x) => [eb[0], eb.at(-1)!].some((y) => near(x, y)))
    }
    // a line borders a fill if its points lie on the fill's outline
    const [line, fill] = a.stroke ? [a, b] : [b, a]
    if (!line.stroke || !fill.fill) return false
    const F = geo.get(fill.id)!
    return ends(line).every((q) => F.getNearestPoint(new paper.Point(q.x, q.y)).getDistance(new paper.Point(q.x, q.y)) < 0.05)
  }
  const seen = new Set([id])
  const queue = list.filter((p) => p.id === id)
  while (queue.length) {
    const a = queue.pop()!
    // spread along lines only: a fill's neighbours share its lines but are not part of it
    for (const b of list) if (!seen.has(b.id) && b.stroke && linked(a, b)) seen.add(b.id), queue.push(b)
  }
  return seen
}

/**
 * Cuts raw paths along the outline `cmds` (a marquee or lasso), as selecting part of a shape in
 * Flash does. Returns the new paths and the ids of the parts inside, which become the selection.
 */
export function cutOut(list: Path[], cmds: Cmd[]): { paths: Path[]; inside: Set<string> } {
  const A = toPaper(cmds)
  const inside = new Set<string>()
  const paths = list.flatMap((p) => {
    const P = toPaper(p.cmds)
    if (!touches(A, P)) return [p]
    const opts = { insert: false, trace: !!p.fill }
    const split = (x: Item) => (p.fill ? pieces(x) : strands(x))
    const ins = split(P.intersect(A, opts) as Item)
    if (!ins.length) return [p]
    const outs = split(P.subtract(A, opts) as Item)
    if (!outs.length) return inside.add(p.id), [p] // wholly inside: unchanged
    const kept = outs.map((q, i) => asPath(p, q, i === 0))
    const cut = ins.map((q) => asPath(p, q, false))
    cut.forEach((q) => inside.add(q.id))
    return [...kept, ...cut]
  })
  return { paths, inside }
}
