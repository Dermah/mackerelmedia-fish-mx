import { expect, test } from 'vitest'
import { bounds, contains, ovalCmds, pencilCmds, rectCmds, simplify, snapAngle, snapSquare, translate } from './geom'
import { emptyDoc, getPaths, keyframeAt, parseDoc, setPaths, type Cmd, type Loc } from './model'

const loc: Loc = { scene: 0, layer: 0, frame: 0 }

test('setPaths is immutable and creates the shape on first draw', () => {
  const a = emptyDoc()
  const b = setPaths(a, loc, [{ id: 'p', cmds: rectCmds({ x: 0, y: 0 }, { x: 10, y: 10 }), fill: '#f00' }])
  expect(getPaths(a, loc)).toEqual([])
  expect(getPaths(b, loc).map((p) => p.id)).toEqual(['p'])
  const c = setPaths(b, loc, [])
  expect(c.scenes[0].timeline.layers[0].keyframes[0].items).toHaveLength(1) // shape reused, not duplicated
  expect(getPaths(b, loc)).toHaveLength(1)
})

test('setPaths off the end of the timeline changes nothing', () => {
  const a = emptyDoc()
  expect(setPaths(a, { ...loc, frame: 5 }, [])).toBe(a)
})

test('keyframeAt finds the span covering a frame', () => {
  const layer = { ...emptyDoc().scenes[0].timeline.layers[0] }
  layer.keyframes = [{ index: 0, duration: 3, items: [] }, { index: 3, duration: 2, items: [] }]
  expect(keyframeAt(layer, 2)?.index).toBe(0)
  expect(keyframeAt(layer, 4)?.index).toBe(3)
  expect(keyframeAt(layer, 5)).toBeUndefined()
})

test('translate and bounds', () => {
  const r = rectCmds({ x: 1, y: 2 }, { x: 11, y: 22 })
  expect(bounds(r)).toEqual({ x: 1, y: 2, w: 10, h: 20 })
  expect(bounds(translate(r, 5, -2))).toEqual({ x: 6, y: 0, w: 10, h: 20 })
  expect(translate(r, 5, 5).at(-1)).toEqual(['Z'])
  expect(bounds(ovalCmds({ x: 0, y: 0 }, { x: 40, y: 20 }))).toEqual({ x: 0, y: 0, w: 40, h: 20 })
})

test('contains', () => {
  expect(contains({ x: 0, y: 0, w: 10, h: 10 }, { x: 2, y: 2, w: 8, h: 8 })).toBe(true)
  expect(contains({ x: 0, y: 0, w: 10, h: 10 }, { x: 2, y: 2, w: 9, h: 8 })).toBe(false)
})

test('simplify drops near-collinear points and keeps corners', () => {
  const line = Array.from({ length: 20 }, (_, i) => ({ x: i, y: i % 2 ? 0.1 : 0 }))
  expect(simplify(line, 0.5)).toEqual([line[0], line[19]])
  const corner = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 10, y: 10 }]
  expect(simplify(corner, 0.5)).toEqual([corner[0], corner[2], corner[4]])
})

test('pencil stroke starts and ends where the pointer did', () => {
  const cmds = pencilCmds([{ x: 0, y: 0 }, { x: 5, y: 9 }, { x: 10, y: 0 }, { x: 20, y: 3 }], 0.5)
  expect(cmds[0]).toEqual(['M', 0, 0])
  expect(cmds.at(-1)).toEqual(['L', 20, 3])
  expect(pencilCmds([{ x: 1, y: 1 }], 1)).toEqual([['M', 1, 1], ['L', 1, 1]]) // a tap makes a dot
})

test('shift constraints', () => {
  const p = snapAngle({ x: 0, y: 0 }, { x: 10, y: 1 })
  expect(p.y).toBeCloseTo(0)
  expect(snapSquare({ x: 0, y: 0 }, { x: 10, y: -4 })).toEqual({ x: 10, y: -10 })
})

test('parseDoc round-trips a saved document and rejects damaged ones', () => {
  const d = setPaths(emptyDoc(), loc, [{ id: 'p', cmds: ovalCmds({ x: 0, y: 0 }, { x: 9, y: 9 }), fill: '#f00', stroke: { color: '#000', width: 1 } }])
  expect(parseDoc(JSON.stringify(d))).toEqual(d)
  expect(() => parseDoc('nope')).toThrow(/not JSON/)
  expect(() => parseDoc('null')).toThrow(/version/)
  expect(() => parseDoc(JSON.stringify({ ...d, version: 2 }))).toThrow(/version/)
  expect(() => parseDoc(JSON.stringify({ ...d, width: 'wide' }))).toThrow(/size/)
  expect(() => parseDoc(JSON.stringify({ ...d, background: 'red;x:y' }))).toThrow(/background/)
  expect(() => parseDoc(JSON.stringify(d).replace('["Z"]', '["Z",1]'))).toThrow(/command/)
  expect(() => parseDoc(JSON.stringify(d).replace('"M",', '"X",'))).toThrow(/command/)
})

test('brushCmds closes a band of the right width around the stroke', async () => {
  const { brushCmds, bounds } = await import('./geom')
  const b = bounds(brushCmds([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }], 10, 0.5))
  expect(b.y).toBeCloseTo(-5)
  expect(b.h).toBeCloseTo(10)
  expect(b.x).toBeLessThan(-4) // round end caps reach past the ends
  expect(b.x + b.w).toBeGreaterThan(104)
  expect(brushCmds([{ x: 3, y: 3 }], 10, 0.5).at(-1)).toEqual(['Z']) // a dab is a dot
})

test('anchorPoints skips the closing duplicate; moveAnchor carries handles and the closing twin', async () => {
  const { anchorPoints, moveAnchor, ovalCmds, rectCmds } = await import('./geom')
  expect(anchorPoints(rectCmds({ x: 0, y: 0 }, { x: 10, y: 10 })).length).toBe(4)
  const oval = ovalCmds({ x: 0, y: 0 }, { x: 10, y: 10 })
  expect(anchorPoints(oval).map((a) => a.i)).toEqual([0, 1, 2, 3])
  const m = moveAnchor(oval, 0, 5, 0)
  expect(m[0]).toEqual(['M', 15, 5])
  expect(m[4].slice(5)).toEqual([15, 5]) // closing segment still meets the start
  expect(m[1][1]).toBe((oval[1][1] as number) + 5) // outgoing handle followed
  expect(m[4][3]).toBe((oval[4][3] as number) + 5) // incoming handle of the closing segment followed
})

test('gradient fills fit the shape, follow its transforms, and survive a save', async () => {
  const { fillFor, transformFill } = await import('./fill')
  const { rectCmds } = await import('./geom')
  const { parseDoc, emptyDoc, setPaths } = await import('./model')
  const g = { kind: 'radial' as const, stops: [{ at: 0, color: '#ffffff' }, { at: 1, color: '#000000' }], matrix: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number] }
  const f = fillFor(g, rectCmds({ x: 10, y: 20 }, { x: 50, y: 40 }))
  expect(typeof f === 'object' && f.matrix).toEqual([20, 0, 0, 10, 30, 30])
  expect(typeof f === 'object' && (transformFill(f, [1, 0, 0, 1, 5, 0]) as typeof g).matrix[4]).toBe(35)
  const d = setPaths(emptyDoc(), { scene: 0, layer: 0, frame: 0 }, [{ id: 'p', cmds: rectCmds({ x: 0, y: 0 }, { x: 1, y: 1 }), fill: f }])
  expect(parseDoc(JSON.stringify(d))).toEqual(d)
})

test('bending a side bends the fill beside it; dragging a corner moves it everywhere', async () => {
  const { bendSegment, moveVertex, rectCmds, lineCmds } = await import('./geom')
  const side = { id: 's', cmds: lineCmds({ x: 0, y: 0 }, { x: 10, y: 0 }) }
  const fill = { id: 'f', cmds: rectCmds({ x: 0, y: 0 }, { x: 10, y: 10 }) }
  const [s, f] = bendSegment([side, fill], 's', 1, { x: 5, y: 0 }, { x: 5, y: -4 })
  expect(s.cmds[1]).toEqual(['Q', 5, -8, 10, 0])
  expect(f.cmds[1]).toEqual(['Q', 5, -8, 10, 0])
  const bottom = { id: 'b', cmds: lineCmds({ x: 0, y: 10 }, { x: 10, y: 10 }) }
  const [b2, f2] = bendSegment([bottom, fill], 'b', 1, { x: 5, y: 10 }, { x: 5, y: 14 })
  expect(b2.cmds[1][0]).toBe('Q')
  expect(f2.cmds.filter((c) => c[0] === 'Q').length).toBe(1) // matched the side running the other way
  // a fill whose top edge is split in two and sits 0.1 below the line (a curved cut, an inset bucket fill)
  const split = { id: 'g', cmds: [['M', 0, 0.1], ['L', 4, 0.1], ['L', 10, 0.1], ['L', 10, 10], ['L', 0, 10], ['Z']] as Cmd[] }
  const [, g] = bendSegment([side, split], 's', 1, { x: 5, y: 0 }, { x: 5, y: -4 })
  expect(g.cmds[1][0]).toBe('C')
  expect(g.cmds[2].slice(-2)).toEqual([10, 0])
  const { pointOn } = await import('./geom')
  const mid = pointOn({ x: 4, y: -3.84 }, g.cmds[2], 1 / 6) // x = 5 on the bent edge: 4 at the top of the bend
  expect(Math.round(mid.y)).toBe(-4)
  // a fill edge running past both ends of the line (the line was split where the fill wasn't)
  const short = { id: 't', cmds: lineCmds({ x: 2, y: 0 }, { x: 8, y: 0 }) }
  const [, h] = bendSegment([short, fill], 't', 1, { x: 5, y: 0 }, { x: 5, y: -4 })
  expect(h.cmds.slice(0, 4).map((c) => c[0])).toEqual(['M', 'C', 'Q', 'C'])
  expect(h.cmds[2]).toEqual(['Q', 5, -8, 8, 0])
  expect(h.cmds[3].slice(-2)).toEqual([10, 0])
  const [m1, m2] = moveVertex([side, fill], { x: 10, y: 0 }, 2, 3)
  expect(m1.cmds[1]).toEqual(['L', 12, 3])
  expect(m2.cmds[1]).toEqual(['L', 12, 3])
})

test('Fill Transform handles stretch, turn and resize a gradient about its centre', async () => {
  const { dragGradient } = await import('./fill')
  const m: [number, number, number, number, number, number] = [10, 0, 0, 10, 50, 50]
  expect(dragGradient(m, 'centre', { x: 50, y: 50 }, { x: 55, y: 45 })).toEqual([10, 0, 0, 10, 55, 45])
  expect(dragGradient(m, 'width', { x: 60, y: 50 }, { x: 70, y: 58 })).toEqual([20, 0, 0, 10, 50, 50]) // only along its direction
  const r = dragGradient(m, 'rotate', { x: 60, y: 40 }, { x: 60, y: 60 }) // a quarter turn
  expect(r.map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([0, 10, -10, 0, 50, 50])
  expect(dragGradient(m, 'size', { x: 57, y: 57 }, { x: 64, y: 64 })).toEqual([20, 0, 0, 20, 50, 50])
})
