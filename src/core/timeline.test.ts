import { expect, test } from 'vitest'
import { rectCmds } from './geom'
import { emptyDoc, parseDoc, timelineOf, type Doc, type Layer, type Loc, type Shape } from './model'

const at: Loc = { scene: 0, layer: 0, frame: 0 }
import { syncSymbols, transformFrames, addMotionGuide, parentOf, setLayerKind, setLabel, addFolder, blockEnd, folded, addLayer, reverseFrames, clearFrames, clearKeyframe, copyFrames, deleteLayer, moveFrames, pasteFrames, insertFrame, insertKeyframe, layerLength, moveFrame, moveLayer, removeFrame, timelineLength, updateLayer } from './timeline'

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
  expect((f6.keyframes[1].items[0] as Shape).paths[0].id).not.toBe('p')
  expect((f6.keyframes[1].items[0] as Shape).paths[0].cmds).toBe(art[0].paths[0].cmds)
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
  let d = updateLayer(emptyDoc(), at, 0, (l) => insertFrame(l, 4))
  d = addLayer(d, at, 0)
  const names = () => d.scenes[0].timeline.layers.map((l) => l.name)
  expect(names()).toEqual(['Layer 2', 'Layer 1'])
  expect(layerLength(d.scenes[0].timeline.layers[0])).toBe(5) // new layer spans the scene
  expect(timelineLength(d.scenes[0].timeline)).toBe(5)
  d = moveLayer(d, at, 0, 1)
  expect(names()).toEqual(['Layer 1', 'Layer 2'])
  d = addLayer(d, at, 1)
  expect(names()).toEqual(['Layer 1', 'Layer 3', 'Layer 2'])
  d = deleteLayer(deleteLayer(d, at, 0), at, 0)
  expect(names()).toEqual(['Layer 2'])
  expect(deleteLayer(d, at, 0)).toBe(d) // never deletes the last layer
  expect(parseDoc(JSON.stringify(d))).toEqual(d)
})

test('parseDoc rejects keyframes that are not contiguous', () => {
  const d = updateLayer(emptyDoc(), at, 0, (l) => insertKeyframe(l, 3, true))
  expect(() => parseDoc(JSON.stringify(d).replace('"index":3', '"index":4'))).toThrow(/keyframe/)
})

test('moveFrame moves a keyframe, and copies an ordinary frame into a new keyframe', () => {
  const l = insertKeyframe(insertFrame(base, 9), 4, true) // [0,4 art] [4,6 blank]
  const d = addLayer(updateLayer(emptyDoc(), at, 0, () => l), at, 1) // layer 0 = l, layer 1 = empty, 10 frames
  const on = (doc: typeof d, i: number) => doc.scenes[0].timeline.layers[i]
  const same = (from: number, to: number) => on(moveFrame(d, at, 0, from, 0, to), 0)
  // keyframe 4 (blank) dragged to 7: frames 4-6 rejoin the first span
  expect(shape(same(4, 7))).toEqual([[0, 7, 1], [7, 3, 0]])
  // first keyframe dragged to 2: a blank keyframe stays behind at 0
  expect(shape(same(0, 2))).toEqual([[0, 2, 0], [2, 2, 1], [4, 6, 0]])
  expect(same(0, 2).keyframes[1].items).toBe(art) // moved, not copied
  // ordinary frame 2 dragged onto keyframe 4: its artwork is copied there, source untouched
  expect(shape(same(2, 4))).toEqual([[0, 4, 1], [4, 6, 1]])
  expect((same(2, 4).keyframes[1].items[0] as Shape).paths[0].id).not.toBe('p')
  // dragged past the end: the layer grows to reach it
  expect(shape(same(4, 12))).toEqual([[0, 12, 1], [12, 1, 0]])
  expect(moveFrame(d, at, 0, 3, 0, 3)).toBe(d)
  expect(moveFrame(d, at, 0, 50, 0, 3)).toBe(d)

  // to another layer: the first keyframe leaves a blank behind and lands on layer 1
  const across = moveFrame(d, at, 0, 0, 1, 3)
  expect(shape(on(across, 0))).toEqual([[0, 4, 0], [4, 6, 0]])
  expect(shape(on(across, 1))).toEqual([[0, 3, 0], [3, 7, 1]])
  // an ordinary frame copied to another layer leaves its own layer unchanged
  const copy = moveFrame(d, at, 0, 2, 1, 2)
  expect(on(copy, 0)).toBe(l)
  expect(shape(on(copy, 1))).toEqual([[0, 2, 0], [2, 8, 1]])
  // locked or missing target layers refuse the drop
  expect(moveFrame(updateLayer(d, at, 1, (x) => ({ ...x, locked: true })), at, 0, 0, 1, 3).scenes[0].timeline.layers[1].keyframes).toHaveLength(1)
  expect(moveFrame(d, at, 0, 0, 5, 3)).toBe(d)
})

test('frame ranges copy, paste, clear and move as blocks', () => {
  const l = insertKeyframe(insertFrame(base, 9), 5, true) // art 0-4, blank 5-9
  const d0 = emptyDoc()
  const d = updateLayer(d0, at, 0, () => l)
  const r = { l0: 0, l1: 0, f0: 2, f1: 6 }
  const clip = copyFrames(d, at, r)
  expect(shape(clip[0])).toEqual([[0, 3, 1], [3, 2, 0]])
  expect((clip[0].keyframes[0].items[0] as Shape).paths[0].id).not.toBe('p') // a fresh copy of the pose
  // pasted past the end: the gap extends the last span
  expect(shape(pasteFrames(d, at, 0, 12, clip).scenes[0].timeline.layers[0])).toEqual([[0, 5, 1], [5, 7, 0], [12, 3, 1], [15, 2, 0]])
  expect(shape(clearFrames(d, at, r).scenes[0].timeline.layers[0])).toEqual([[0, 2, 1], [2, 5, 0], [7, 3, 0]])
  // Paste Frames onto selected frame 1: it gives way to the clip, and frames 2-9 move along by 4
  expect(shape(pasteFrames(d, at, 0, 1, clip, 1).scenes[0].timeline.layers[0])).toEqual([[0, 1, 1], [1, 3, 1], [4, 2, 0], [6, 3, 1], [9, 5, 0]])
  // drag frames 0-1 three frames right: they leave blanks behind and the art splits around them
  expect(shape(moveFrames(d, at, { l0: 0, l1: 0, f0: 0, f1: 1 }, 0, 3).scenes[0].timeline.layers[0])).toEqual([[0, 2, 0], [2, 1, 1], [3, 2, 1], [5, 5, 0]])
})

test('reverse plays a range backwards', () => {
  const l = insertKeyframe(insertFrame(base, 9), 5, true) // art 0-4, blank 5-9
  const d = updateLayer(emptyDoc(), at, 0, () => l)
  expect(shape(reverseFrames(d, at, { l0: 0, l1: 0, f0: 0, f1: 9 }).scenes[0].timeline.layers[0])).toEqual([[0, 5, 0], [5, 5, 1]])
})

test('layer folders: add, move in and out, collapse, delete with contents', () => {
  const at: Loc = { scene: 0, layer: 0, frame: 0 }
  const names = (d: Doc) => timelineOf(d, at)!.layers.map((l) => '.'.repeat(l.depth ?? 0) + l.name)
  let d = addLayer(addLayer(emptyDoc(), at, 0), at, 0) // Layer 3, Layer 2, Layer 1
  d = addFolder(d, at, 0)
  expect(names(d)).toEqual(['Folder 1', 'Layer 3', 'Layer 2', 'Layer 1'])
  d = moveLayer(d, at, 2, 0) // Layer 2 onto the folder: inside it
  d = moveLayer(d, at, 3, 0) // Layer 1 too, at the top of the folder
  expect(names(d)).toEqual(['Folder 1', '.Layer 1', '.Layer 2', 'Layer 3'])
  expect(blockEnd(timelineOf(d, at)!.layers, 0)).toBe(3)
  d = addLayer(d, at, 2) // a new layer above Layer 2 lands in the folder
  expect(names(d)).toEqual(['Folder 1', '.Layer 1', '.Layer 4', '.Layer 2', 'Layer 3'])
  d = moveLayer(d, at, 0, 4) // the folder and its contents move below Layer 3
  expect(names(d)).toEqual(['Layer 3', 'Folder 1', '.Layer 1', '.Layer 4', '.Layer 2'])
  d = moveLayer(d, at, 4, 0) // Layer 2 out of the folder, above Layer 3
  expect(names(d)).toEqual(['Layer 2', 'Layer 3', 'Folder 1', '.Layer 1', '.Layer 4'])
  expect(names(moveLayer(d, at, 4, 5))).toEqual(['Layer 2', 'Layer 3', 'Folder 1', '.Layer 1', 'Layer 4']) // below the last row: out of the folder
  d = updateLayer(d, at, 2, (l) => ({ ...l, open: false }))
  expect(timelineOf(d, at)!.layers.map((_, i, ls) => folded(ls, i))).toEqual([false, false, false, true, true])
  d = updateLayer(d, at, 2, (l) => ({ ...l, keyframes: [{ index: 0, duration: 3, items: [] }] }))
  expect(timelineOf(d, at)!.layers[2].keyframes).toEqual([]) // folders never hold frames
  d = deleteLayer(d, at, 2)
  expect(names(d)).toEqual(['Layer 2', 'Layer 3'])
  expect(parseDoc(JSON.stringify(addFolder(d, at, 0))).scenes[0].timeline.layers[0].kind).toBe('folder')
})

test('frame labels sit on keyframes and can be cleared', () => {
  const at: Loc = { scene: 0, layer: 0, frame: 0 }
  let d = setLabel(emptyDoc(), at, 'intro')
  expect(timelineOf(d, at)!.layers[0].keyframes[0].label).toBe('intro')
  d = setLabel(d, at, '')
  expect('label' in timelineOf(d, at)!.layers[0].keyframes[0]).toBe(false)
})

test('masks take in the layer below; motion guides take in the layer they guide; deleting either releases them', () => {
  const at: Loc = { scene: 0, layer: 0, frame: 0 }
  const kinds = (d: Doc) => timelineOf(d, at)!.layers.map((l) => '.'.repeat(l.depth ?? 0) + l.kind + (l.locked ? '!' : ''))
  let d = addLayer(emptyDoc(), at, 0) // Layer 2, Layer 1
  d = setLayerKind(d, at, 0, 'mask')
  expect(kinds(d)).toEqual(['mask!', '.normal!'])
  expect(parentOf(timelineOf(d, at)!.layers, 1)).toBe(0)
  d = deleteLayer(d, at, 0)
  expect(kinds(d)).toEqual(['normal!'])
  d = addMotionGuide(d, at, 0)
  expect(kinds(d)).toEqual(['guide', '.normal!'])
  d = setLayerKind(d, at, 0, 'normal')
  expect(kinds(d)).toEqual(['normal', 'normal!'])
})

test('Edit Multiple Frames moves the art on every keyframe showing in the range', () => {
  const at: Loc = { scene: 0, layer: 0, frame: 0 }
  const l = insertKeyframe(insertFrame(base, 9), 5, false) // art on keyframes at 0 and 5
  const d = transformFrames(updateLayer(emptyDoc(), at, 0, () => l), at, [0], 3, 6, [1, 0, 0, 1, 7, 0])
  const xs = timelineOf(d, at)!.layers[0].keyframes.map((k) => ((k.items[0] as Shape).paths[0].cmds[0] as number[])[1])
  const was = l.keyframes.map((k) => ((k.items[0] as Shape).paths[0].cmds[0] as number[])[1])
  expect(xs).toEqual(was.map((x) => x + 7)) // keyframe 0 shows through frame 4, so it's in range too
})

test('Synchronize Symbols: a graphic carries on across keyframes', () => {
  const at: Loc = { scene: 0, layer: 0, frame: 0 }
  const sym = { id: 's', name: 'Spin', kind: 'graphic' as const, timeline: { layers: [{ ...emptyDoc().scenes[0].timeline.layers[0], keyframes: [{ index: 0, duration: 8, items: [] }] }] } }
  const inst = (id: string) => ({ type: 'instance' as const, id, symbolId: 's', matrix: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number] })
  let d: Doc = { ...emptyDoc(), library: { s: sym } }
  d = updateLayer(d, at, 0, (l) => ({ ...l, keyframes: [{ index: 0, duration: 5, items: [inst('a')] }, { index: 5, duration: 5, items: [inst('b')] }, { index: 10, duration: 5, items: [inst('c')] }] }))
  d = syncSymbols(d, at, { l0: 0, l1: 0, f0: 0, f1: 0 })
  const ff = timelineOf(d, at)!.layers[0].keyframes.map((k) => (k.items[0] as { firstFrame?: number }).firstFrame ?? 0)
  expect(ff).toEqual([0, 5, 2]) // 0+5, then 5+5 wraps at 8
})
