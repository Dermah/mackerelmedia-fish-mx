import { expect, test } from 'vitest'
import { bounds, ovalCmds, rectCmds } from './geom'
import { morphAt, prepareMorph } from './morph'
import type { Path } from './model'
import { itemsAt } from './tween'
import { defaultTween } from './tween'

const sq: Path = { id: 'a', cmds: rectCmds({ x: 0, y: 0 }, { x: 100, y: 100 }), fill: '#ff0000' }
const disc: Path = { id: 'b', cmds: ovalCmds({ x: 200, y: 0 }, { x: 260, y: 60 }), fill: '#0000ff' }

test('a square morphs into a circle: same ends, colours and size blend between', () => {
  const m = prepareMorph([sq], [disc])
  const b = (t: number) => bounds(morphAt(m, t)[0].cmds)
  expect(b(0)).toEqual(bounds(sq.cmds))
  const end = b(1), want = bounds(disc.cmds)
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(end[k]).toBeCloseTo(want[k], 5)
  const mid = b(0.5)
  expect(mid.x).toBeCloseTo(100, 0) // halfway from 0 to 200
  expect(mid.w).toBeGreaterThan(60)
  expect(mid.w).toBeLessThan(100)
  expect(morphAt(m, 0.5)[0].fill).toBe('#800080')
})

test('a path with no partner shrinks to its centre; shape tweens run through itemsAt', () => {
  const extra: Path = { id: 'c', cmds: rectCmds({ x: 0, y: 200 }, { x: 20, y: 220 }), fill: '#00ff00' }
  const m = prepareMorph([sq, extra], [disc])
  const gone = bounds(morphAt(m, 1)[1].cmds)
  expect(gone.w).toBeCloseTo(0, 5)
  expect(gone.x).toBeCloseTo(10, 5)
  const layer = {
    name: 'L', visible: true, locked: false, outline: false, kind: 'normal' as const,
    keyframes: [
      { index: 0, duration: 4, items: [{ type: 'shape' as const, id: 's', paths: [sq] }], tween: { ...defaultTween, kind: 'shape' as const } },
      { index: 4, duration: 1, items: [{ type: 'shape' as const, id: 't', paths: [disc] }] },
    ],
  }
  const at2 = itemsAt(layer, layer.keyframes[0], 2)[0]
  expect(at2.type === 'shape' && bounds(at2.paths[0].cmds).x).toBeCloseTo(100, 0)
})

test('lines meeting end to end morph as one outline', () => {
  const stroke = { color: '#000000', width: 1 }
  const side = (x0: number, y0: number, x1: number, y1: number, id: string): Path => ({ id, cmds: [['M', x0, y0], ['L', x1, y1]], stroke })
  const sides = [side(0, 0, 100, 0, 's1'), side(100, 0, 100, 100, 's2'), side(0, 100, 100, 100, 's3'), side(0, 0, 0, 100, 's4')]
  const m = prepareMorph(sides, [{ id: 'o', cmds: ovalCmds({ x: 0, y: 0 }, { x: 100, y: 100 }), stroke }])
  expect(m.length).toBe(1)
  expect(morphAt(m, 0)[0].cmds.at(-1)).toEqual(['Z'])
  expect(bounds(morphAt(m, 0)[0].cmds)).toEqual({ x: 0, y: 0, w: 100, h: 100 })
})

test('a shape hint decides which point goes where', () => {
  // a square to the same square: unhinted it stays still; hinted, its top-left corner travels to the bottom-right
  const m0 = prepareMorph([sq], [sq])
  expect(morphAt(m0, 0.5)[0].cmds[0]).toEqual(['M', 0, 0])
  const m1 = prepareMorph([sq], [sq], [[{ x: 0, y: 0 }, { x: 100, y: 100 }]])
  const [, x, y] = morphAt(m1, 1)[0].cmds[0] as [string, number, number]
  expect([x, y]).toEqual([100, 100])
})

test('a motion tween on a motion guide follows the guide line, and Orient to Path turns with it', () => {
  // the guide: a half circle from (0,0) over the top to (200,0), centre (100,0), radius 100
  const arc: Path = { id: 'g', cmds: [['M', 0, 0], ['C', 0, -133.33, 200, -133.33, 200, 0]], stroke: { color: '#000000', width: 1 } }
  const guide = { index: 0, duration: 11, items: [{ type: 'shape' as const, id: 'gs', paths: [arc] }] }
  const box = (x: number) => ({ type: 'group' as const, id: 'b', matrix: [1, 0, 0, 1, x, 0] as [number, number, number, number, number, number], items: [] })
  const layer = {
    name: 'L', visible: true, locked: false, outline: false, kind: 'normal' as const,
    keyframes: [
      { index: 0, duration: 10, items: [box(0)], tween: { ...defaultTween, orient: true } },
      { index: 10, duration: 1, items: [box(200)] },
    ],
  }
  const mid = itemsAt(layer, layer.keyframes[0], 5, guide)[0]
  if (mid.type !== 'group') throw new Error('expected the group')
  expect(mid.matrix[4]).toBeCloseTo(100, 0) // over the top of the arc, not straight across
  expect(mid.matrix[5]).toBeCloseTo(-100, 0)
  // it started heading straight up and is now heading right: a quarter turn
  expect(mid.matrix[0]).toBeCloseTo(0, 1)
  expect(Math.abs(mid.matrix[1])).toBeCloseTo(1, 1)
})

test('colours with alpha blend and transform', async () => {
  const { lerpColor } = await import('./morph')
  const { transformColor } = await import('./color')
  expect(lerpColor('#ff000000', '#ff0000', 0.5)).toBe('#ff000080')
  expect(lerpColor('#000000', '#ffffff', 0.5)).toBe('#808080')
  expect(transformColor([1, 1, 1, 0.5, 0, 0, 0, 0], '#ff000080')).toBe('rgba(255,0,0,0.25098039215686274)')
})
