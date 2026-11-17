import { expect, test } from 'vitest'
import { rectCmds } from './geom'
import { identity, rotateAbout, translation, type Matrix } from './matrix'
import { emptyDoc, getItems, setItems, type Doc, type Instance, type Loc } from './model'
import { createMotionTween, insertFrame, insertKeyframe, layerLength, setTween, updateLayer } from './timeline'
import { defaultTween, easeTime, itemsAt, tweenEnd, tweenMatrix } from './tween'

const close = (m: Matrix, n: Matrix) => m.forEach((v, i) => expect(v).toBeCloseTo(n[i], 6))
const at: Loc = { scene: 0, layer: 0, frame: 0 }
const layer = (d: Doc) => d.scenes[0].timeline.layers[0]

test('tweenMatrix lerps position and scale, and turns rigidly the short way round', () => {
  close(tweenMatrix(translation(0, 0), translation(10, 20), 0.5, defaultTween), translation(5, 10))
  close(tweenMatrix([1, 0, 0, 1, 0, 0], [3, 0, 0, 3, 0, 0], 0.5, defaultTween), [2, 0, 0, 2, 0, 0])
  const o = { x: 0, y: 0 }
  close(tweenMatrix(rotateAbout(0.1, o), rotateAbout(-0.1 + 2 * Math.PI, o), 0.5, defaultTween), rotateAbout(0, o))
  close(tweenMatrix(rotateAbout(0, o), rotateAbout(0, o), 0.5, { ...defaultTween, rotate: 'cw', times: 1 }), rotateAbout(Math.PI, o))
  close(tweenMatrix(rotateAbout(0, o), rotateAbout(Math.PI / 2, o), 0.5, { ...defaultTween, rotate: 'ccw', times: 0 }), rotateAbout(-Math.PI * 0.75, o))
  close(tweenMatrix(rotateAbout(0.3, o), rotateAbout(1, o), 0.5, { ...defaultTween, rotate: 'none' }), rotateAbout(0.3, o))
  close(tweenMatrix([1, 0, 0, 1, 0, 0], [4, 0, 0, 4, 0, 0], 0.5, { ...defaultTween, scale: false }), [1, 0, 0, 1, 0, 0])
  close(tweenMatrix([-1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 8, 0], 0.5, defaultTween), [-1, 0, 0, 1, 4, 0]) // flipped stays flipped
  // spinning about a transformation point keeps that point still
  const c = { x: 10, y: 5 }
  close(tweenMatrix(identity, identity, 0.5, { ...defaultTween, rotate: 'cw', times: 1 }, c), rotateAbout(Math.PI, c))
})

test('easeTime keeps the ends and bends the middle', () => {
  expect(easeTime(0, 100)).toBe(0)
  expect(easeTime(1, -100)).toBe(1)
  expect(easeTime(0.5, 100)).toBeGreaterThan(0.5) // ease out: fast start
  expect(easeTime(0.5, -100)).toBeLessThan(0.5)
})

test('Create Motion Tween wraps raw drawing in a symbol, adds an end keyframe, and tweens between them', () => {
  let d = emptyDoc()
  d = setItems(d, at, [{ type: 'shape', id: 's', paths: [{ id: 'p', cmds: rectCmds({ x: 0, y: 0 }, { x: 10, y: 10 }), fill: '#f00' }] }])
  d = updateLayer(d, at, 0, (l) => insertFrame(l, 9))
  d = createMotionTween(d, at)
  expect(Object.values(d.library).map((s) => s.name)).toEqual(['Tween 1'])
  const [k0, k1] = layer(d).keyframes
  expect([k0.index, k0.duration, k1.index, k1.duration, layerLength(layer(d))]).toEqual([0, 9, 9, 1, 10])
  expect(tweenEnd(layer(d), k0)).toBe(k1)
  // move the end instance and check the halfway frame
  const endLoc = { ...at, frame: 9 }
  const inst = getItems(d, endLoc)!.find((i) => i.type === 'instance') as Instance
  d = setItems(d, endLoc, [{ ...inst, matrix: translation(90, 0) }])
  const mid = itemsAt(layer(d), layer(d).keyframes[0], 3).find((i) => i.type === 'instance') as Instance
  close(mid.matrix, translation(5 + 85 / 3, 5 - 5 / 3)) // from its centre (5,5) a third of the way to (90,0)
  expect(getItems(d, { ...at, frame: 3 })).toContainEqual(mid)
})

test('editing mid-tween splits a tweening keyframe there; F6 mid-tween keeps the pose', () => {
  let d = emptyDoc()
  d = updateLayer(d, at, 0, (l) => insertFrame(l, 4))
  d = setItems(d, at, [{ type: 'group', id: 'g', matrix: translation(0, 0), items: [] }])
  d = createMotionTween(d, at)
  d = setItems(d, { ...at, frame: 4 }, [{ type: 'group', id: 'g', matrix: translation(40, 0), items: [] }])
  const moved = setItems(d, { ...at, frame: 2 }, [{ type: 'group', id: 'g', matrix: translation(0, 50), items: [] }])
  expect(layer(moved).keyframes.map((k) => [k.index, k.duration, !!k.tween])).toEqual([[0, 2, true], [2, 2, true], [4, 1, false]])
  const f6 = updateLayer(d, at, 0, (l) => insertKeyframe(l, 1, false))
  const g = layer(f6).keyframes[1].items[0] as Instance
  close(g.matrix, translation(10, 0))
  expect(layer(setTween(d, at)).keyframes[0].tween).toBeUndefined()
})

test('colour effects become transforms, compose, and fade along a tween', async () => {
  const { effectTransform, transformColor, combine } = await import('./color')
  expect(transformColor(effectTransform({ kind: 'brightness', amount: 100 }), '#336699')).toBe('rgba(255,255,255,1)')
  expect(transformColor(effectTransform({ kind: 'brightness', amount: -50 }), '#808080')).toBe('rgba(64,64,64,1)')
  expect(transformColor(effectTransform({ kind: 'tint', color: '#ff0000', amount: 50 }), '#000000')).toBe('rgba(128,0,0,1)')
  const half = effectTransform({ kind: 'alpha', amount: 50 })
  expect(transformColor(combine(half, half), '#000000')).toBe('rgba(0,0,0,0.25)')
  let d = emptyDoc()
  d = { ...d, library: { s: { id: 's', name: 'S', kind: 'graphic', timeline: { layers: [] } } } }
  d = updateLayer(d, at, 0, (l) => insertFrame(l, 2))
  d = setItems(d, at, [{ type: 'instance', id: 'i', symbolId: 's', matrix: translation(0, 0) }])
  d = createMotionTween(d, at)
  d = setItems(d, { ...at, frame: 2 }, [{ type: 'instance', id: 'i', symbolId: 's', matrix: translation(0, 0), effect: { kind: 'alpha', amount: 0 } }])
  const mid = itemsAt(layer(d), layer(d).keyframes[0], 1)[0] as Instance
  expect(mid.effect?.kind === 'advanced' && mid.effect.ct[3]).toBeCloseTo(0.5)
})

test('Create Motion Tween leaves a keyframe that already holds a symbol alone, even with an empty shape beside it', () => {
  let d = emptyDoc()
  d = { ...d, library: { s: { id: 's', name: 'Boxular', kind: 'movieclip', timeline: { layers: [] } } } }
  d = updateLayer(d, at, 0, (l) => insertFrame(l, 9))
  d = setItems(d, at, [{ type: 'shape', id: 'e', paths: [] }, { type: 'instance', id: 'i', symbolId: 's', matrix: translation(0, 0) }])
  d = updateLayer(d, at, 0, (l) => insertKeyframe(l, 9, false))
  d = createMotionTween(d, at)
  expect(Object.keys(d.library)).toEqual(['s'])
  expect(tweenEnd(layer(d), layer(d).keyframes[0])).toBe(layer(d).keyframes[1])
})
