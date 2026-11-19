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

/**
 * Trace Bitmap: pixels whose colours differ by at most `threshold` (the sum of the red, green and blue
 * differences) share a colour; areas smaller than `minArea` pixels join a neighbouring colour; then
 * each colour's areas are outlined. Transparent pixels stay empty. At most 64 colours.
 */
export function traceColors(rgba: Uint8ClampedArray, w: number, h: number, threshold: number, minArea: number): { color: string; loops: Point[][] }[] {
  const label = new Int32Array(w * h).fill(-1)
  const seeds: number[][] = [], sums: number[][] = []
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] < 128) continue
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2]
    let best = -1, bestD = Infinity
    for (let c = 0; c < seeds.length; c++) {
      const d = Math.abs(seeds[c][0] - r) + Math.abs(seeds[c][1] - g) + Math.abs(seeds[c][2] - b)
      if (d < bestD) (best = c), (bestD = d)
    }
    if (bestD > threshold && seeds.length < 64) (best = seeds.length), seeds.push([r, g, b]), sums.push([0, 0, 0, 0])
    label[i] = best
    sums[best][0] += r, sums[best][1] += g, sums[best][2] += b, sums[best][3]++
  }
  // small areas take the colour of a pixel just outside them
  const seen = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || label[i] < 0) continue
    const area = [i], c = label[i]
    seen[i] = 1
    let outside = -1
    for (let n = 0; n < area.length; n++) {
      const p = area[n], x = p % w
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= w * h) continue
        if (label[q] === c) !seen[q] && ((seen[q] = 1), area.push(q))
        else if (label[q] >= 0) outside = label[q]
      }
    }
    if (area.length < minArea && outside >= 0) for (const p of area) label[p] = outside
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0')
  return seeds.flatMap((_, c) => {
    const [r, g, b, n] = sums[c]
    if (!label.includes(c)) return []
    return [{ color: '#' + hex(r / n) + hex(g / n) + hex(b / n), loops: traceMask((x, y) => label[y * w + x] === c, w, h) }]
  })
}

/**
 * Magic Wand: the pixels joined to (x, y) whose colour is within `threshold` of its own (largest difference
 * in any of red, green and blue), as a mask. Transparent pixels never join.
 */
export function wandMask(rgba: Uint8ClampedArray, w: number, h: number, x: number, y: number, threshold: number): Uint8Array {
  const mask = new Uint8Array(w * h)
  const s = (y * w + x) * 4, [r, g, b] = [rgba[s], rgba[s + 1], rgba[s + 2]]
  if (rgba[s + 3] < 128) return mask
  const near = (i: number) => rgba[i * 4 + 3] >= 128 && Math.max(Math.abs(rgba[i * 4] - r), Math.abs(rgba[i * 4 + 1] - g), Math.abs(rgba[i * 4 + 2] - b)) <= threshold
  const stack = [y * w + x]
  mask[y * w + x] = 1
  while (stack.length) {
    const i = stack.pop()!, px = i % w
    for (const j of [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < w * h && !mask[j] && near(j)) (mask[j] = 1), stack.push(j)
  }
  return mask
}
