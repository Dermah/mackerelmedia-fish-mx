// Turns a bitmap mask into outlines: Break Apart on text traces each rendered letter, and the same
// will serve Trace Bitmap. Follows the pixel edges between inside and outside, then simplifies them.
import { simplify } from './geom'
import type { Cmd, Point } from './model'

/** The closed outlines (outer edges and holes) of the pixels where `inside(x, y)` holds, in pixel corners. */
export function traceMask(inside: (x: number, y: number) => boolean, w: number, h: number): Point[][] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && inside(x, y)
  // every pixel side with inside on one side and outside on the other, going clockwise round the inside
  const from = new Map<string, Point[]>()
  const add = (a: Point, b: Point) => {
    const k = `${a.x},${a.y}`
    from.set(k, [...(from.get(k) ?? []), b])
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue
      if (!at(x, y - 1)) add({ x, y }, { x: x + 1, y })
      if (!at(x + 1, y)) add({ x: x + 1, y }, { x: x + 1, y: y + 1 })
      if (!at(x, y + 1)) add({ x: x + 1, y: y + 1 }, { x, y: y + 1 })
      if (!at(x - 1, y)) add({ x, y: y + 1 }, { x, y })
    }
  const loops: Point[][] = []
  for (const [k, ends] of from)
    while (ends.length) {
      const [x, y] = k.split(',').map(Number)
      const loop: Point[] = [{ x, y }]
      let next = ends.pop()!
      while (next.x !== x || next.y !== y) {
        loop.push(next)
        const more = from.get(`${next.x},${next.y}`)
        if (!more?.length) break // can't happen for a closed mask; stop rather than loop
        next = more.pop()!
      }
      loops.push(loop)
    }
  return loops
}

/** Outlines as one even-odd fill path, simplified to within `tol` pixels and mapped by `toLocal`. */
export function outlineCmds(loops: Point[][], tol: number, toLocal: (p: Point) => Point): Cmd[] {
  return loops.flatMap((loop) => {
    // start at the leftmost-topmost point, always a corner, so simplifying doesn't keep a stray point mid-side
    const s = loop.reduce((best, p, i) => (p.x < loop[best].x || (p.x === loop[best].x && p.y < loop[best].y) ? i : best), 0)
    const ring = [...loop.slice(s), ...loop.slice(0, s)]
    const pts = simplify([...ring, ring[0]], tol).slice(0, -1)
    if (pts.length < 3) return []
    return [...pts.map((p, i): Cmd => {
      const q = toLocal(p)
      return [i ? 'L' : 'M', q.x, q.y]
    }), ['Z'] as Cmd]
  })
}
