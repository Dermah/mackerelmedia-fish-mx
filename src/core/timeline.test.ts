import { expect, test } from 'vitest'
import { rectCmds } from './geom'
import { emptyDoc, parseDoc, type Layer } from './model'
import { addLayer, clearKeyframe, deleteLayer, insertFrame, insertKeyframe, layerLength, moveLayer, removeFrame, sceneLength, updateLayer } from './timeline'

const art = [{ type: 'shape' as const, id: 's', paths: [{ id: 'p', cmds: rectCmds({ x: 0, y: 0 }, { x: 1, y: 1 }), fill: '#f00' }] }]
const base: Layer = { ...emptyDoc().scenes[0].timeline.layers[0], keyframes: [{ index: 0, duration: 1, items: art }] }
const shape = (l: Layer) => l.keyframes.map((k) => [k.index, k.duration, k.items.length])

test('insertFrame extends to a frame past the end, or lengthens the span under it', () => {
  const l = insertFrame(base, 9)
  expect(shape(l)).toEqual([[0, 10, 1]])
  expect(shape(insertFrame(insertKeyframe(l, 5, true), 2))).toEqual([[0, 6, 1], [6, 5, 0]])
  expect(shape(insertFrame({ ...base, keyframes: [] }, 3))).toEqual([[0, 4, 0]])
})

test('removeFrame shortens a span and drops it at zero', () => {
  const l = insertKeyframe(insertFrame(base, 3), 2, true) // [0,2] [2,2]
  expect(shape(removeFrame(l, 0))).toEqual([[0, 1, 1], [1, 2, 0]])
  expect(shape(removeFrame(removeFrame(l, 0), 0))).toEqual([[0, 2, 0]])
  expect(removeFrame(l, 99)).toBe(l)
})

test('insertKeyframe copies artwork with new ids (F6) or starts blank (F7)', () => {
  const l = insertFrame(base, 9)
  const f6 = insertKeyframe(l, 4, false)
  expect(shape(f6)).toEqual([[0, 4, 1], [4, 6, 1]])
  expect(f6.keyframes[1].items[0].paths[0].id).not.toBe('p')
  expect(f6.keyframes[1].items[0].paths[0].cmds).toBe(art[0].paths[0].cmds)
  expect(shape(insertKeyframe(l, 4, true))).toEqual([[0, 4, 1], [4, 6, 0]])
  expect(insertKeyframe(f6, 4, true)).toBe(f6) // already a keyframe
  expect(shape(insertKeyframe(base, 5, false))).toEqual([[0, 5, 1], [5, 1, 1]]) // past the end
  expect(shape(insertKeyframe(base, 1, true))).toEqual([[0, 1, 1], [1, 1, 0]]) // immediately after the end
  expect(shape(insertKeyframe({ ...base, keyframes: [] }, 2, true))).toEqual([[0, 2, 0], [2, 1, 0]])
})

test('clearKeyframe merges into the previous span; the first keyframe is emptied instead', () => {
  const l = insertKeyframe(insertFrame(base, 9), 4, true)
  expect(shape(clearKeyframe(l, 4))).toEqual([[0, 10, 1]])
  expect(shape(clearKeyframe(l, 0))).toEqual([[0, 4, 0], [4, 6, 0]])
  expect(clearKeyframe(l, 5)).toBe(l)
})

test('layers: add, delete, move', () => {
  let d = updateLayer(emptyDoc(), 0, 0, (l) => insertFrame(l, 4))
  d = addLayer(d, 0, 0)
  const names = () => d.scenes[0].timeline.layers.map((l) => l.name)
  expect(names()).toEqual(['Layer 2', 'Layer 1'])
  expect(layerLength(d.scenes[0].timeline.layers[0])).toBe(5) // new layer spans the scene
  expect(sceneLength(d, 0)).toBe(5)
  d = moveLayer(d, 0, 0, 1)
  expect(names()).toEqual(['Layer 1', 'Layer 2'])
  d = addLayer(d, 0, 1)
  expect(names()).toEqual(['Layer 1', 'Layer 3', 'Layer 2'])
  d = deleteLayer(deleteLayer(d, 0, 0), 0, 0)
  expect(names()).toEqual(['Layer 2'])
  expect(deleteLayer(d, 0, 0)).toBe(d) // never deletes the last layer
  expect(parseDoc(JSON.stringify(d))).toEqual(d)
})

test('parseDoc rejects keyframes that are not contiguous', () => {
  const d = updateLayer(emptyDoc(), 0, 0, (l) => insertKeyframe(l, 3, true))
  expect(() => parseDoc(JSON.stringify(d).replace('"index":3', '"index":4'))).toThrow(/keyframe/)
})
