import { expect, test } from 'vitest'
import { bounds, lineCmds, moveVertex, ovalCmds, rectCmds } from './geom'
import { connected, eraseArea, mergeAdd, regionAt } from './merge'
import type { Path } from './model'

const stroke = { color: '#000000', width: 1 }
const rect = (x0: number, y0: number, x1: number, y1: number, fill = '#ff0000', id = 'r'): Path[] => [
  { id: id + 'f', cmds: rectCmds({ x: x0, y: y0 }, { x: x1, y: y1 }), fill },
  { id: id + 's', cmds: rectCmds({ x: x0, y: y0 }, { x: x1, y: y1 }), stroke },
]
const fills = (l: Path[]) => l.filter((p) => p.fill)
const lines = (l: Path[]) => l.filter((p) => p.stroke)

test('a rectangle outline breaks into four sides', () => {
  const l = mergeAdd([], rect(0, 0, 10, 10))
  expect(fills(l).length).toBe(1)
  expect(lines(l).length).toBe(4)
})

test('a new fill cuts the fill and erases the lines it covers; the same colour joins up', () => {
  const base = mergeAdd([], rect(0, 0, 100, 100, '#ff0000', 'a'))
  const cut = mergeAdd(base, [{ id: 'c', cmds: ovalCmds({ x: 80, y: 40 }, { x: 120, y: 60 }), fill: '#0000ff' }])
  const red = fills(cut).find((p) => p.fill === '#ff0000')!
  expect(bounds(red.cmds).w).toBeCloseTo(100, 0) // still there, with a bite out of its right edge
  // the right side line is broken where the blue oval covers it
  const right = lines(cut).filter((p) => bounds(p.cmds).x > 99)
  expect(right.length).toBe(2)
  const joined = mergeAdd(base, [{ id: 'j', cmds: rectCmds({ x: 90, y: 0 }, { x: 150, y: 50 }), fill: '#ff0000' }])
  expect(fills(joined).length).toBe(1)
  expect(bounds(fills(joined)[0].cmds).w).toBeCloseTo(150, 0)
})

test('lines split each other where they cross, and a line across a fill divides it', () => {
  const l = mergeAdd(mergeAdd([], [{ id: 'h', cmds: lineCmds({ x: 0, y: 50 }, { x: 100, y: 50 }), stroke }]), [{ id: 'v', cmds: lineCmds({ x: 50, y: 0 }, { x: 50, y: 100 }), stroke }])
  expect(lines(l).length).toBe(4)
  const f = mergeAdd([{ id: 'f', cmds: rectCmds({ x: 0, y: 0 }, { x: 100, y: 100 }), fill: '#00ff00' }], [{ id: 'x', cmds: lineCmds({ x: -10, y: 50 }, { x: 110, y: 50 }), stroke }])
  expect(fills(f).length).toBe(2)
})

test('the eraser cuts fills and lines; the bucket finds the area lines enclose', () => {
  const base = mergeAdd([], rect(0, 0, 100, 100))
  const erased = eraseArea(base, rectCmds({ x: 40, y: -10 }, { x: 60, y: 110 }))
  expect(fills(erased).length).toBe(2)
  // a triangle of separate lines
  let tri: Path[] = []
  for (const [a, b] of [[{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 100, y: 0 }, { x: 50, y: 80 }], [{ x: 50, y: 80 }, { x: 0, y: 0 }]])
    tri = mergeAdd(tri, [{ id: String(tri.length), cmds: lineCmds(a, b), stroke }])
  const inside = regionAt(tri, { x: 50, y: 30 })
  expect(inside && bounds(inside).w).toBeCloseTo(100, 0)
  expect(regionAt(tri, { x: 200, y: 200 })).toBeNull()
})

test('double-click selection follows connected lines and a fill takes its outline', () => {
  const l = mergeAdd([], rect(0, 0, 10, 10))
  const side = lines(l)[0].id
  expect(connected(l, side).size).toBe(4)
  expect(connected(l, fills(l)[0].id).size).toBe(5)
})

test('a marquee across a shape selects just the part inside it', async () => {
  const { cutOut } = await import('./merge')
  const base = mergeAdd([], rect(0, 0, 100, 100))
  const { paths, inside } = cutOut(base, rectCmds({ x: 50, y: -10 }, { x: 200, y: 200 }))
  const sel = paths.filter((p) => inside.has(p.id))
  expect(sel.some((p) => p.fill && Math.abs(bounds(p.cmds).x - 50) < 0.01)).toBe(true)
  expect(paths.filter((p) => p.fill).length).toBe(2)
  expect(sel.filter((p) => p.stroke).length).toBe(3) // right side whole, top and bottom halves
})

test('a bucket fill between separate lines follows a dragged corner', () => {
  let tri: Path[] = []
  for (const [a, b] of [[{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 100, y: 0 }, { x: 50, y: 80 }], [{ x: 50, y: 80 }, { x: 0, y: 0 }]])
    tri = mergeAdd(tri, [{ id: String(tri.length), cmds: lineCmds(a, b), stroke }])
  const area = regionAt(tri, { x: 50, y: 30 })!
  expect(area.filter((c) => c[0] === 'L').length).toBe(3) // exactly the three sides
  const moved = moveVertex([...tri, { id: 'f', cmds: area, fill: '#ff0000' }], { x: 50, y: 80 }, 0, 20)
  expect(bounds(moved.find((p) => p.id === 'f')!.cmds).h).toBeCloseTo(100, 3)
})

test('a fill joining a same-colour fill erases only the lines under the new fill', () => {
  const oval = ovalCmds({ x: 60, y: -20 }, { x: 140, y: 40 })
  const out = mergeAdd(rect(0, 0, 100, 100), [{ id: 'of', cmds: oval, fill: '#ff0000' }, { id: 'os', cmds: oval, stroke }])
  expect(fills(out).length).toBe(1)
  // the rectangle's outline survives outside the oval: left, bottom and parts of top and right
  const outside = lines(out).filter((p) => bounds(p.cmds).x < 50 || bounds(p.cmds).y > 50)
  expect(outside.length).toBeGreaterThan(0)
  expect(lines(out).some((p) => bounds(p.cmds).y + bounds(p.cmds).h > 99)).toBe(true)
})

test('bending a curve carries the part of a fill edge that runs along it', async () => {
  const { bendSegment, nearestCmd, pointOn } = await import('./geom')
  const oval = ovalCmds({ x: 60, y: -20 }, { x: 140, y: 40 })
  const out = mergeAdd(rect(0, 0, 100, 100), [{ id: 'of', cmds: oval, fill: '#ff0000' }, { id: 'os', cmds: oval, stroke }])
  const arc = lines(out).find((p) => bounds(p.cmds).w > 70)!
  const grab = { x: 66, y: -4 } // on the oval's upper-left arc, which the fill's edge follows only from the rectangle's top up
  const i = nearestCmd(arc.cmds, grab)
  const bent = bendSegment(out, arc.id, i, grab, { x: 56, y: -14 })
  const f0 = fills(out)[0], f1 = fills(bent)[0]
  expect(f1.cmds).not.toEqual(f0.cmds)
  // the fill's edge now passes through where the line was dragged to
  let from = { x: 0, y: 0 }, best = Infinity
  for (const c of f1.cmds) {
    if (c[0] !== 'M' && c[0] !== 'Z') for (let k = 0; k <= 50; k++) {
      const q = pointOn(from, c, k / 50)
      best = Math.min(best, Math.hypot(q.x - 56, q.y + 14))
    }
    if (c[0] !== 'Z') from = { x: c[c.length - 2] as number, y: c[c.length - 1] as number }
  }
  expect(best).toBeLessThan(0.5)
})

test('the bucket can close small gaps between lines', () => {
  // a triangle whose last side stops 4 short of the first corner
  let tri: Path[] = []
  for (const [a, b] of [[{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 100, y: 0 }, { x: 50, y: 80 }], [{ x: 50, y: 80 }, { x: 2.5, y: 3.8 }]])
    tri = mergeAdd(tri, [{ id: String(tri.length), cmds: lineCmds(a, b), stroke }])
  expect(regionAt(tri, { x: 50, y: 30 })).toBeNull() // leaks out through the gap
  const area = regionAt(tri, { x: 50, y: 30 }, 10)!
  expect(area).not.toBeNull()
  const b = bounds(area)
  expect(b.x).toBeLessThan(1) // reaches right into the corners
  expect(b.w).toBeGreaterThan(98)
  expect(b.y + b.h).toBeGreaterThan(79)
})
